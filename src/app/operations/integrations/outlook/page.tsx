import {coexistenceRequested} from '@/lib/venue/public-shadow-policy.mjs';
import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/lib/venue/access';
import { discoverOutlookMetadata, outlookDiscoveryBlockers, probeOutlookLeadSources, approvedPreviewSelection } from '@/lib/venue/graph';
import { identifyFolderMail } from '@/lib/venue/intake';
import { database } from '@/lib/venue/db';
import { previewShadowAllowed,previewShadowStart } from '@/lib/venue/outlook-shadow';
import { startCapture,pauseCapture,pollCapture } from './actions';
import {readPreviewSelection,pinPreviewSelection} from '@/lib/venue/outlook-selection';
import type {PreviewOutlookSelection} from '@/lib/venue/graph';

export const dynamic='force-dynamic';
export const maxDuration=60;
export const metadata:Metadata={title:'Outlook discovery',robots:{index:false,follow:false}};

export default async function OutlookDiscovery({searchParams}:{searchParams:Promise<{capture?:string}>}){
 const staff=await currentStaff();
 if(!staff||staff.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
 const {capture}=await searchParams;
 const blockers=outlookDiscoveryBlockers();
 const enabled=blockers.length===0;
 let result:Awaited<ReturnType<typeof discoverOutlookMetadata>>|null=null;
 let probes:Awaited<ReturnType<typeof probeOutlookLeadSources>>|null=null;
 let readFailed=false;
 let selection:PreviewOutlookSelection|null=null;
 let selectionStatus='not_tested';
 if(enabled)try{
  result=await discoverOutlookMetadata();
  selection=await readPreviewSelection();
  const wasPinned=Boolean(selection);
  const candidate=selection??(coexistenceRequested()?null:approvedPreviewSelection(result));
  probes=await probeOutlookLeadSources(result,identifyFolderMail,undefined,process.env,candidate);
  if(candidate&&probes.ready){
   selection=wasPinned?candidate:await pinPreviewSelection(candidate);
   selectionStatus='verified_pinned';
  }else {selectionStatus=wasPinned?'pinned_needs_review':'selection_needs_review';probes={...probes,ready:false};}
 }catch{readFailed=true;probes=null;selectionStatus='selection_unavailable';}
 // Record status even when configuration blocks Graph, but only on the approved preview.
 // Never store environment values, samples or guest information.
 const staging=process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration';
 const revision=/^[0-9a-f]{7,40}$/i.test(process.env.VERCEL_GIT_COMMIT_SHA??'')?process.env.VERCEL_GIT_COMMIT_SHA!.slice(0,7):'unavailable';
 let saved=false;
 if(staging)try{
  const checks:Record<string,string>={
   outlook_ui_revision:revision,
   outlook_probe_selection:selectionStatus,
   outlook_probe_gate:enabled?'configured':blockers.join(', '),
   outlook_probe_scope:result?.mailOutside==='access_denied'&&result?.calendarOutside==='access_denied'?'verified':'review',
   outlook_probe_primary_folder:probes?.primaryMatch?'matched':'not_matched',
   outlook_probe_calendar:probes?.calendarStatus??'not_tested',
   outlook_probe_ready:probes?.ready?'verified_read_only':'review',
  };
  for(const key of ['eventective','website','weddingpro'])checks['outlook_probe_'+key]='not_tested';
  for(const folder of probes?.folders??[])checks['outlook_probe_'+folder.key]=folder.status+'; sampled='+folder.sampled+'; review='+folder.review+'; eligible='+folder.eligible+'; ignored='+folder.ignored;
  await database()`insert into public.venue_integration_health(key,status) select * from jsonb_each_text(${JSON.stringify(checks)}::text::jsonb) on conflict(key) do update set status=excluded.status,checked_at=now()`;
  saved=true;
 }catch{/* A diagnostic storage failure must not hide the live result. */}
 let start:string|undefined;
 let pollHealth:{key:string;status:string;checked_at:Date}[]=[];
 let reviews:{source:string;folder:string;subject:string;received_at:string}[]=[];
 let captureStorage=true, historyStorage=true;
 if(previewShadowAllowed())try{start=await previewShadowStart();}catch{captureStorage=false;}
 if(previewShadowAllowed())try{
  pollHealth=await database()<typeof pollHealth>`select key,status,checked_at from public.venue_integration_health where key like 'outlook_poll_%' or key='outlook_scheduler_last' order by key`;
  reviews=await database()<typeof reviews>`select payload->>'source' as source,payload->>'folder' as folder,payload->>'subject' as subject,
    payload->>'receivedAt' as received_at from venue_activity where kind='marketplace_needs_recipient' and payload ? 'folder' order by created_at desc limit 20`;
 }catch{historyStorage=false;}
 const selectedFolder=selection?.folders.weddingpro??process.env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID;
 const selectedCalendar=selection?.calendarId??process.env.HORSEHEAD_GRAPH_CALENDAR_ID;
 const scopeVerified=result?.mailOutside==='access_denied'&&result?.calendarOutside==='access_denied';
 return <section className="content-width venue-tool">
  <Link href="/operations/integrations">Back to integration diagnostics</Link>
  <h1>Outlook discovery</h1>
  <p>Read-only metadata from the authorized Horsehead contact mailbox. A bounded sample of recent inquiry headers and a calendar-view read verify access. No message bodies, event subjects, drafts, sends, bookings or lead imports are requested.</p>
  <p>Staging build: {revision}</p>
   <h2>Shadow lead capture</h2>
   <p>Start from the current time to capture only new messages in the three approved folders. Capturing creates PMS staging records or review items; it never replies to customers, processes AI jobs, or modifies Outlook. Historical messages are not imported by this control.</p>
   {capture==='enabled'&&<p role="status">Shadow capture enabled. Run a poll to check new messages.</p>}
   {capture==='checked'&&<p role="status">Shadow poll completed.</p>}
   {capture==='paused'&&<p role="status">Shadow capture paused.</p>}
   {capture==='review'&&<p role="status">Capture needs review. Check the connection and per-folder results.</p>}
   {blockers.length>0&&<p role="status">Discovery blocked by: {blockers.join(', ')}. Check those variables in the approved Preview environment.</p>}
   {enabled&&!previewShadowAllowed()&&<p role="status">HORSEHEAD_SMS_MODE must be shadow.</p>}
   {selectionStatus==='verified_pinned'&&<p role="status">The three approved folders and default Horsehead calendar are verified and pinned directly from Outlook. No ID copying is required.</p>}
   {selectionStatus==='pinned_needs_review'&&<p role="status">A previously pinned folder or calendar changed. Capture is blocked until reviewed; IDs are not automatically replaced.</p>}
   {readFailed&&<p role="status">The Outlook read failed. Try refreshing the diagnostic.</p>}
   {enabled&&!probes?.ready&&!readFailed&&<p role="status">The folder, mailbox isolation or calendar checks have not passed. Review the results below.</p>}
   {staging&&!saved&&<p role="status">The diagnostic could not be saved to the staging database.</p>}
   {!captureStorage&&<p role="status">Capture state could not be read from the database.</p>}
   {!historyStorage&&<p role="status">Poll history or review records could not be loaded.</p>}
   {start?<>
    <p>Capture starts {start} (UTC). The manual poll and scheduled endpoint have separate timestamps below. Recurring execution must be verified in Vercel.</p>
    <form action={pollCapture}><button className="button button-dark" disabled={!probes?.ready||!saved||!previewShadowAllowed()||!captureStorage}>Poll all three folders now</button></form>
    <form action={pauseCapture}><button className="button" disabled={!previewShadowAllowed()||!captureStorage}>Pause new capture</button></form>
    <p>Pausing prevents future polls; an in-flight poll may finish. Restarting begins at the new start time.</p>
   </>:<form action={startCapture}><button className="button button-dark" disabled={coexistenceRequested()||!probes?.ready||!saved||!previewShadowAllowed()||!captureStorage}>Enable shadow capture from now</button></form>}
   {pollHealth.length>0&&<ul className="venue-windows">{pollHealth.map(row=><li key={row.key}><strong>{row.key==='outlook_scheduler_last'?'Scheduled endpoint (last run)':row.key.replace('outlook_poll_','').replaceAll('_',' ')}</strong><span>{row.status.replaceAll('_',' ')} · {row.checked_at.toISOString()}</span></li>)}</ul>}
   {reviews.length>0&&<><h3>Recent leads requiring recipient review</h3><p>Open the matching message in Outlook and verify its actual guest recipient. No automated reply is authorized.</p><ul className="venue-windows">{reviews.map((r,i)=><li key={i}><strong>{r.subject||'Inquiry without subject'}</strong><span>{r.folder} · {r.source} · {r.received_at}</span></li>)}</ul></>}

  {!result?<p role="status">{enabled?'No Outlook result returned.':'Discovery is disabled. Check the configuration above.'}</p>:<>
  <h2>Mailbox isolation</h2>
  <ul>
   <li>Contact mail folders: {result.mail.status.replaceAll('_',' ')}</li>
   <li>Contact calendars: {result.calendars.status.replaceAll('_',' ')}</li>
   <li>Scott mailbox mail access: {result.mailOutside.replaceAll('_',' ')}</li>
   <li>Scott mailbox calendar access: {result.calendarOutside.replaceAll('_',' ')}</li>
  </ul>
  <p role="status">{scopeVerified?'Both out-of-scope requests returned access denied.':'Mailbox isolation is not verified. Do not enable intake or sending.'} Check existing Entra application grants separately.</p>
  {probes&&<>
   <h2>Lead source connection tests</h2>
   <p>Existing approved folders are discovered by their exact Inbox paths. Only aggregate results are displayed or saved.</p>
   <ul className="venue-windows">{probes.folders.map(folder=><li key={folder.key}>
    <strong>{folder.key==='weddingpro'?'Wedding Pro':folder.key==='website'?'Website leads':'Eventective'}</strong>
    <span>{folder.status.replaceAll('_',' ')} · {folder.sampled} sampled · {folder.review} require review · {folder.eligible} match configured sender rules · {folder.ignored} ignored</span>
    {Object.keys(folder.sources).length>0&&<span>{Object.entries(folder.sources).map(([source,n])=>source+': '+n).join(' · ')}</span>}
   </li>)}</ul>
   <p>Wedding Pro folder ID: {probes.primaryMatch?'matches':'does not match'} the approved selection.</p>
   <p>Calendar ID: {probes.calendarMatch?'matches':'does not match'} the approved selection. Calendar view: {probes.calendarStatus.replaceAll('_',' ')}.</p>
   <p role="status">{probes.ready?'All three lead folders and the calendar passed read-only checks.':'One or more connection checks require review.'} {saved?'Diagnostic result saved.':'Diagnostic storage unavailable.'}</p>

  </>}
  <h2>Mail folders</h2>
  <p>Select only an owner-approved dedicated inquiry folder. Do not point automated intake at the entire existing inbox.</p>
  {result.mail.truncated&&<p>Folder discovery reached its safety limit. The list is incomplete.</p>}
  {result.mail.entries.length?<ul className="venue-windows">{result.mail.entries.map(folder=><li key={folder.id}><strong>{folder.path}{folder.id===selectedFolder?' (configured)':''}</strong><span style={{overflowWrap:'anywhere'}}>{folder.id}</span></li>)}</ul>:<p>No folder metadata returned.</p>}
  <h2>Calendars</h2>
  <p>Confirm which calendar is authoritative for venue tours and event holds before configuring it.</p>
  {result.calendars.truncated&&<p>Calendar discovery reached its safety limit. The list is incomplete.</p>}
  {result.calendars.entries.length?<ul className="venue-windows">{result.calendars.entries.map(calendar=><li key={calendar.id}><strong>{calendar.name}{calendar.isDefault?' (default)':''}{calendar.id===selectedCalendar?' (configured)':''}</strong><span style={{overflowWrap:'anywhere'}}>{calendar.id}</span></li>)}</ul>:<p>No calendar metadata returned.</p>}
  </>}
  <p>Verified selections are saved only in staging. Shadow capture changes PMS staging state; it does not change Outlook configuration.</p>
 </section>;
}
