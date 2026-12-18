import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentStaff } from '@/lib/venue/access';
import { discoverOutlookMetadata, outlookDiscoveryEnabled } from '@/lib/venue/graph';

export const dynamic='force-dynamic';
export const maxDuration=60;
export const metadata:Metadata={title:'Outlook discovery',robots:{index:false,follow:false}};

export default async function OutlookDiscovery(){
 const staff=await currentStaff();
 if(!staff||staff.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
 const enabled=outlookDiscoveryEnabled();
 const result=enabled?await discoverOutlookMetadata():null;
 const selectedFolder=process.env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID;
 const selectedCalendar=process.env.HORSEHEAD_GRAPH_CALENDAR_ID;
 const scopeVerified=result?.mailOutside==='access_denied'&&result?.calendarOutside==='access_denied';
 return <section className="content-width venue-tool">
  <Link href="/operations/integrations">Back to integration diagnostics</Link>
  <h1>Outlook discovery</h1>
  <p>Read-only metadata from the authorized Horsehead contact mailbox. No messages, event contents, drafts, send operations or database imports are requested.</p>
  {!result?<p role="status">Discovery is disabled. Configure the branch-scoped Graph credentials and keep the Preview site, automation and bootstrap switches off with email in shadow mode.</p>:<>
  <h2>Mailbox isolation</h2>
  <ul>
   <li>Contact mail folders: {result.mail.status.replaceAll('_',' ')}</li>
   <li>Contact calendars: {result.calendars.status.replaceAll('_',' ')}</li>
   <li>Scott mailbox mail access: {result.mailOutside.replaceAll('_',' ')}</li>
   <li>Scott mailbox calendar access: {result.calendarOutside.replaceAll('_',' ')}</li>
  </ul>
  <p role="status">{scopeVerified?'Both out-of-scope requests returned access denied.':'Mailbox isolation is not verified. Do not enable intake or sending.'} Check existing Entra application grants separately.</p>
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
