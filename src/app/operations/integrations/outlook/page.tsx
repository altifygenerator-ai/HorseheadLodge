import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/lib/venue/access';
import { discoverOutlookMetadata, outlookDiscoveryEnabled, probeOutlookLeadSources } from '@/lib/venue/graph';
import { identifyFolderMail } from '@/lib/venue/intake';
import { database } from '@/lib/venue/db';
import { previewShadowAllowed,previewShadowStart } from '@/lib/venue/outlook-shadow';
import { startCapture,pauseCapture,pollCapture } from './actions';

export const dynamic='force-dynamic';
export const maxDuration=60;
export const metadata:Metadata={title:'Outlook discovery',robots:{index:false,follow:false}};

export default async function OutlookDiscovery({searchParams}:{searchParams:Promise<{capture?:string}>}){
 const staff=await currentStaff();
 if(!staff||staff.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
 const {capture}=await searchParams;
 const enabled=outlookDiscoveryEnabled();
 const result=enabled?await discoverOutlookMetadata():null;
 const probes=result?await probeOutlookLeadSources(result,identifyFolderMail):null;
 // Store only fixed status labels and aggregate counts, never sample contents or contact details.
 let saved=false;
 if(probes)try{
  const checks:Record<string,string>={
   outlook_probe_scope:result?.mailOutside==='access_denied'&&result?.calendarOutside==='access_denied'?'verified':'review',
   outlook_probe_primary_folder:probes.primaryMatch?'matched':'not_matched',
   outlook_probe_calendar:probes.calendarStatus,
   outlook_probe_ready:probes.ready?'verified_read_only':'review',
  };
  for(const folder of probes.folders)checks['outlook_probe_'+folder.key]=folder.status+'; sampled='+folder.sampled+'; review='+folder.review+'; eligible='+folder.eligible+'; ignored='+folder.ignored;
  await database()`insert into public.venue_integration_health(key,status) select * from jsonb_each_text(${JSON.stringify(checks)}::text::jsonb) on conflict(key) do update set status=excluded.status,checked_at=now()`;
  saved=true;
 }catch{/* A diagnostic storage failure must not hide the live result. */}
 let start:string|undefined;
 let pollHealth:{key:string;status:string;checked_at:Date}[]=[];
 let reviews:{source:string;folder:string;subject:string;received_at:string}[]=[];
 let captureStorage=true;
 if(previewShadowAllowed())try{
  start=await previewShadowStart();
  pollHealth=await database()<typeof pollHealth>`select key,status,checked_at from public.venue_integration_health where key like 'outlook_poll_%' order by key`;
  reviews=await database()<typeof reviews>`select payload->>'source' as source,payload->>'folder' as folder,payload->>'subject' as subject,
    payload->>'receivedAt' as received_at from venue_activity where kind='marketplace_needs_recipient' and payload ? 'folder' order by created_at desc limit 20`;
 }catch{captureStorage=false;}
 const selectedFolder=process.env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID;
 const selectedCalendar=process.env.HORSEHEAD_GRAPH_CALENDAR_ID;
 const scopeVerified=result?.mailOutside==='access_denied'&&result?.calendarOutside==='access_denied';
 return <section className="content-width venue-tool">
  <Link href="/operations/integrations">Back to integration diagnostics</Link>
  <h1>Outlook discovery</h1>
  <p>Read-only metadata from the authorized Horsehead contact mailbox. A bounded sample of recent inquiry headers and a calendar-view read verify access. No message bodies, event subjects, drafts, sends, bookings or lead imports are requested.</p>
  {!result?<p role="status">Discovery is disabled. Configure the branch-scoped Graph credentials and keep the Preview site, automation and bootstrap switches off with email in shadow mode.</p>:<>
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
   <p>Wedding Pro folder ID: {probes.primaryMatch?'matches':'does not match'} configured ID.</p>
   <p>Calendar ID: {probes.calendarMatch?'matches':'does not match'} configured ID. Calendar view: {probes.calendarStatus.replaceAll('_',' ')}.</p>
   <p role="status">{probes.ready?'All three lead folders and the calendar passed read-only checks.':'One or more connection checks require review.'} {saved?'Diagnostic result saved.':'Diagnostic storage unavailable.'}</p>
   <h2>Shadow lead capture</h2>
   <p>Start from the current time to capture only new messages in the three approved folders. Capturing creates PMS staging records or review items; it never replies to customers, processes AI jobs, or modifies Outlook. Historical messages are not imported by this control.</p>
   {capture==='enabled'&&<p role="status">Shadow capture enabled. Run a poll to check new messages.</p>}
   {capture==='checked'&&<p role="status">Shadow poll completed.</p>}
   {capture==='paused'&&<p role="status">Shadow capture paused.</p>}
   {capture==='review'&&<p role="status">Capture needs review. Check the connection and per-folder results.</p>}
   {!captureStorage?<p>Capture status is unavailable.</p>:start?<>
    <p>Capture starts {start} (UTC). It is not a scheduled import until a scheduler is configured.</p>
    <form action={pollCapture}><button className="button button-dark" disabled={!probes.ready}>Poll all three folders now</button></form>
    <form action={pauseCapture}><button className="button">Pause new capture</button></form>
    <p>Pausing prevents future polls; an in-flight poll may finish. Restarting begins at the new start time.</p>
   </>:<form action={startCapture}><button className="button button-dark" disabled={!probes.ready||!saved||!previewShadowAllowed()}>Enable shadow capture from now</button></form>}
   {pollHealth.length>0&&<ul className="venue-windows">{pollHealth.map(row=><li key={row.key}><strong>{row.key.replace('outlook_poll_','').replaceAll('_',' ')}</strong><span>{row.status.replaceAll('_',' ')} · {row.checked_at.toISOString()}</span></li>)}</ul>}
   {reviews.length>0&&<><h3>Recent leads requiring recipient review</h3><p>Open the matching message in Outlook and verify its actual guest recipient. No automated reply is authorized.</p><ul className="venue-windows">{reviews.map((r,i)=><li key={i}><strong>{r.subject||'Inquiry without subject'}</strong><span>{r.folder} · {r.source} · {r.received_at}</span></li>)}</ul></>}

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
  <p>Configuration is not changed by this screen. Add the selected IDs only to the staging environment and retain shadow mode.</p>
 </section>;
}
