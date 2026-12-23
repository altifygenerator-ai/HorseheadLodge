import {renderLodgeMail} from './lodge-mail.ts';
type Address = { emailAddress?: { address?: string; name?: string } };
export type Mail = {
  hasAttachments?: boolean;
  conversationId?: string; internetMessageId?: string;
  id: string;
  subject?: string;
  body?: { content?: string };
  receivedDateTime: string;
  from?: Address;
  replyTo?: Address[];
  isDraft?: boolean;
  internetMessageHeaders?: { name: string; value: string }[];
};

type Busy = {
  id: string;
  start: { dateTime: string };
  end: { dateTime: string };
  showAs?: string;
  isCancelled?: boolean;
};

export class GraphError extends Error {
  status:number;
  constructor(status:number) {
    super('Microsoft Graph response ' + status);
    this.status=status;
  }
}

let token: { value: string; expires: number } | undefined;
const base = 'https://graph.microsoft.com/v1.0';
const timeout = () => AbortSignal.timeout(10_000);
export const graphConfigured = () => Boolean(
  process.env.HORSEHEAD_GRAPH_CLIENT_ID && process.env.HORSEHEAD_GRAPH_CLIENT_SECRET &&
  process.env.HORSEHEAD_GRAPH_TENANT_ID && process.env.HORSEHEAD_GRAPH_MAILBOX,
);
export const calendarConfigured = () => graphConfigured() && (Boolean(process.env.HORSEHEAD_GRAPH_CALENDAR_ID)||outlookDiscoveryEnabled());

async function accessToken() {
  if (token && token.expires > Date.now()) return token.value;
  if (!graphConfigured()) throw new Error('Outlook is not configured.');
  const tenant = encodeURIComponent(process.env.HORSEHEAD_GRAPH_TENANT_ID!);
  const response = await fetch('https://login.microsoftonline.com/' + tenant + '/oauth2/v2.0/token', {
    method: 'POST',
    redirect:'error',
    signal: timeout(),
    body: new URLSearchParams({
      client_id: process.env.HORSEHEAD_GRAPH_CLIENT_ID!,
      client_secret: process.env.HORSEHEAD_GRAPH_CLIENT_SECRET!,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
  });
  if (!response.ok) throw new GraphError(response.status);
  const result: { access_token: string; expires_in: number } = await response.json();
  token = { value: result.access_token, expires: Date.now() + (result.expires_in - 60) * 1000 };
  return token.value;
}

function requireLiveGraphWrites() {
  if(process.env.VERCEL_ENV==='preview')throw new Error('Outlook writes disabled in preview.');
  if(process.env.HORSEHEAD_SEND_MODE!=='live')throw new Error('Outlook writes disabled in shadow mode.');
}
async function graph<T = undefined>(url: string, method = 'GET', body?: object): Promise<T> {
  const endpoint = new URL(url, base + '/');
  if (endpoint.origin !== 'https://graph.microsoft.com') throw new Error('Invalid Graph pagination origin.');
  if(method!=='GET')requireLiveGraphWrites();
  const response = await fetch(endpoint, {
    redirect:'error',
    method,
    cache: 'no-store',
    signal: timeout(),
    headers: {
      Authorization: 'Bearer ' + await accessToken(),
      'Content-Type': 'application/json',
      Prefer: 'IdType="ImmutableId", outlook.body-content-type="text", outlook.timezone="UTC"',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new GraphError(response.status);
  return response.status === 204 || response.status === 202 ? undefined as T : response.json();
}

const mailbox = () => base + '/users/' + encodeURIComponent(process.env.HORSEHEAD_GRAPH_MAILBOX!);
const calendar = async () => {
  // The owner-reviewed Preview selection supersedes only the staging ID; production retains its configured ID.
  const selection=outlookDiscoveryEnabled()?await (await import('./outlook-selection')).readPreviewSelection():null;
  const id=selection?.calendarId??process.env.HORSEHEAD_GRAPH_CALENDAR_ID;
  if(!id)throw Error('A verified Outlook calendar is required.');
  return mailbox()+'/calendars/'+encodeURIComponent(id);
};

async function list<T>(url: string, limit: number) {
  const results: T[] = [];
  const collection=new URL(url), seen=new Set<string>();
  let next: string | undefined = url;
  while (next && results.length < limit) {
    const pageUrl=new URL(next);
    if(pageUrl.origin!==collection.origin||pageUrl.pathname!==collection.pathname||seen.has(pageUrl.href)||seen.size>=40)
      throw Error('Invalid Graph continuation.');
    seen.add(pageUrl.href);
    const page: { value: T[]; '@odata.nextLink'?: string } = await graph(pageUrl.href);
    if(!Array.isArray(page.value))throw Error('Invalid Graph response.');
    results.push(...page.value);
    next = page['@odata.nextLink'];
  }
  if (next||results.length>limit) throw new Error('The Graph result exceeded the configured limit.');
  return results;
}

export async function inbox(since: Date, folder=process.env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID, until?:Date) {
  if (!folder) throw new Error('An Outlook inquiry folder is required.');
  const params = new URLSearchParams({
    '$filter': 'receivedDateTime ge ' + since.toISOString() + (until?' and receivedDateTime lt '+until.toISOString():''),
    '$select': until?'id,conversationId,internetMessageId,hasAttachments,subject,body,receivedDateTime,from,isDraft':'id,conversationId,internetMessageId,hasAttachments,subject,body,receivedDateTime,from,replyTo,isDraft,internetMessageHeaders',
    '$top': '50',
  });
  return list<Mail>(mailbox() + '/mailFolders/' + encodeURIComponent(folder) + '/messages?' + params, 1000);
}

export async function busyTimes(start: Date, end: Date) {
  if (!calendarConfigured()) return [];
  const params = new URLSearchParams({
    startDateTime: start.toISOString(), endDateTime: end.toISOString(),
    '$top': '100', '$select': 'id,start,end,isCancelled,showAs',
  });
  const items = await list<Busy>((await calendar()) + '/calendarView?' + params, 1000);
  const utc = (s: string) => new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s : s + 'Z');
  return items.filter(e => !e.isCancelled && e.showAs !== 'free')
    .map(e => ({ id:e.id, start: utc(e.start.dateTime), end: utc(e.end.dateTime) }));
}

export async function projectTour(tour: { id: string; starts_at: Date; ends_at: Date }) {
  requireLiveGraphWrites();
  return graph<{ id: string }>((await calendar()) + '/events', 'POST', {
    subject: 'Horsehead Lake Lodge tour',
    start: { dateTime: tour.starts_at.toISOString().slice(0, -1), timeZone: 'UTC' },
    end: { dateTime: tour.ends_at.toISOString().slice(0, -1), timeZone: 'UTC' },
    showAs: 'busy',
    transactionId: tour.id,
  });
}

export async function removeTour(id: string) {
  requireLiveGraphWrites();
  try {
    await graph(mailbox() + '/events/' + encodeURIComponent(id), 'DELETE');
  } catch (error) {
    if (!(error instanceof GraphError && error.status === 404)) throw error;
  }
}

export async function createDraft(to: string, subject: string, text: string, replyToId?: string) {
  requireLiveGraphWrites();
  const drafts = mailbox() + '/messages';
  const content = {
    body: { contentType: 'HTML', content: renderLodgeMail(replyToId?'inquiry':/deposit received/i.test(subject)?'deposit':/your horsehead lake lodge tour/i.test(subject)?'tour':'followup',text).html },
    toRecipients: [{ emailAddress: { address: to } }],
  };
  if (!replyToId) return graph<{ id: string }>(drafts, 'POST', { subject, ...content });
  const original = drafts + '/' + encodeURIComponent(replyToId);
  const draft = await graph<{ id: string }>(original + '/createReply', 'POST', { message: content });
  return draft;
}

export async function sendDraft(id: string) {
  requireLiveGraphWrites();
  const message = mailbox() + '/messages/' + encodeURIComponent(id);
  const draft = await graph<{ isDraft: boolean }>(message + '?$select=isDraft');
  if (draft.isDraft) await graph(message + '/send', 'POST');
}

export async function draftStillPending(id: string) {
  const draft = await graph<{ isDraft: boolean }>(mailbox() + '/messages/' + encodeURIComponent(id) + '?$select=isDraft');
  return draft.isDraft;
}

export async function fetchTourEvent(id: string) {
  try {
    const item = await graph<Busy>(mailbox() + '/events/' + encodeURIComponent(id) + '?$select=id,start,end,isCancelled,showAs');
    const utc = (s: string) => new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s : s+'Z');
    return { canceled: Boolean(item.isCancelled), start:utc(item.start.dateTime), end:utc(item.end.dateTime) };
  } catch(error) {
    if (error instanceof GraphError && error.status===404) return null;
    throw error;
  }
}

export async function findTourEvents(start:Date,end:Date,busyOnly=false) {
  if(!calendarConfigured())throw Error('Calendar is not authorized.');
  const params=new URLSearchParams({startDateTime:start.toISOString(),endDateTime:end.toISOString(),
    '$select':'id,subject,start,end,isCancelled,showAs','$top':'100'});
  const items=await list<Busy&{subject?:string}>((await calendar())+'/calendarView?'+params,1000);
  const utc=(s:string)=>new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(s)?s:s+'Z');
  return items.filter(e=>!e.isCancelled&&(!busyOnly||e.showAs!=='free')).map(e=>({id:e.id,subject:e.subject??'',start:utc(e.start.dateTime),end:utc(e.end.dateTime)}));
}

/** Explicit owner diagnostics; never fetch messages or event bodies. */
type DiscoveryEnv = Record<string,string|undefined>;
type MetadataRow = { id:string; name:string; path:string; isDefault?:boolean; children?:number };
type MetadataCheck = {status:string; entries:MetadataRow[]; truncated:boolean};
type DiscoveryReader = (url:string)=>Promise<unknown>;
/** Fixed diagnostic labels: never expose credential values or token responses. */
export function outlookDiscoveryBlockers(env:DiscoveryEnv=process.env):string[]{
  const checks:Record<string,boolean>={
    VERCEL_ENV:env.VERCEL_ENV==='preview'||(env.VERCEL_ENV==='production'&&env.HHL_STAFF_DESK==='true'&&env.HORSEHEAD_SMS_MODE==='shadow'),
    VERCEL_GIT_COMMIT_REF:env.VERCEL_GIT_COMMIT_REF===(env.VERCEL_ENV==='production'?'main':'feature/horsehead-staging-integration'),
    HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS:env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='false',
    NEXT_PUBLIC_SITE_LIVE:env.NEXT_PUBLIC_SITE_LIVE==='false',
    NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE:env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false',
    HORSEHEAD_SEND_MODE:env.HORSEHEAD_SEND_MODE==='shadow',
    HORSEHEAD_GRAPH_MAILBOX:env.HORSEHEAD_GRAPH_MAILBOX?.toLowerCase()==='contact@horseheadlakelodge.com',
    HORSEHEAD_GRAPH_TENANT_ID:env.HORSEHEAD_GRAPH_TENANT_ID==='bd4a9c8b-6d3f-4fd7-ae85-6ab54fed4cda',
    HORSEHEAD_GRAPH_CLIENT_ID:env.HORSEHEAD_GRAPH_CLIENT_ID==='2c5f7215-d79c-4c86-abfb-e8aac43333d5',
    HORSEHEAD_GRAPH_CLIENT_SECRET:Boolean(env.HORSEHEAD_GRAPH_CLIENT_SECRET),
  };
  return Object.keys(checks).filter(key=>!checks[key]);
}
export const outlookDiscoveryEnabled=(env:DiscoveryEnv=process.env)=>outlookDiscoveryBlockers(env).length===0;
const metaStatus = (error:unknown) => error instanceof GraphError ? 'graph_http_'+error.status : 'read_unavailable';

export async function discoverOutlookMetadata(
  read:DiscoveryReader=(url)=>graph<unknown>(url), env:DiscoveryEnv=process.env,
) {
  if(!outlookDiscoveryEnabled(env)) throw new Error('Outlook discovery disabled.');
  const email='contact@horseheadlakelodge.com';
  const target=base+'/users/'+encodeURIComponent(email);
  const outside=base+'/users/'+encodeURIComponent('scott@horseheadlakelodge.com');
  const deadline=Date.now()+25000;
  async function enumerate(kind:'mailFolders'|'calendars'):Promise<MetadataCheck>{
    const entries:MetadataRow[]=[];
    const seen=new Set<string>();
    const pages=new Set<string>();
    const queue=[{url:target+'/'+kind,parent:'',depth:0}];
    const select=kind==='mailFolders'?'id,displayName,childFolderCount':'id,name,isDefaultCalendar';
    let requests=0,truncated=false;
    try{
      while(queue.length){
        const {url,parent,depth}=queue.shift()!;
        const collection=new URL(url);
        let next:string|undefined=url+'?$select='+select+'&$top=50';
        while(next){
          if(requests>=24 || entries.length>=200 || Date.now()>deadline){truncated=true;break;}
          const current=new URL(next);
          if(current.origin!==collection.origin || current.pathname!==collection.pathname ||
             pages.has(current.href)) throw new Error('Invalid metadata continuation.');
          pages.add(current.href); requests++;
          const raw=await read(current.href) as {value?:unknown;'@odata.nextLink'?:unknown};
          if(!Array.isArray(raw.value))throw new Error('Invalid metadata response.');
          for(const item of raw.value){
            if(entries.length>=200){truncated=true;break;}
            const id=item?.id, name=kind==='mailFolders'?item?.displayName:item?.name;
            if(typeof id!=='string'||!id||typeof name!=='string'||seen.has(id))continue;
            seen.add(id);
            const path=parent?parent+' / '+name:name;
            const children=kind==='mailFolders'&&Number.isSafeInteger(item.childFolderCount)?item.childFolderCount:0;
            entries.push({id,name,path,...(kind==='calendars'?{isDefault:item.isDefaultCalendar===true}:{children})});
            if(children>0){
              if(depth>=4)truncated=true;
              else queue.push({url:target+'/mailFolders/'+encodeURIComponent(id)+'/childFolders',parent:path,depth:depth+1});
            }
          }
          next=typeof raw['@odata.nextLink']==='string'?raw['@odata.nextLink']:undefined;
        }
        if(requests>=24||entries.length>=200||Date.now()>deadline){if(queue.length)truncated=true;break;}
      }
      return {status:requests>0?'verified_read_only':'not_tested',entries,truncated};
    }catch(error){return {status:metaStatus(error),entries:[],truncated:false};}
  }
  // Only ask for an opaque identifier and discard the response. A 403 is the expected result;
  // a 404, token failure or timeout does not prove the scope is restricted.
  async function outsideScope(kind:'mailFolders'|'calendars',positive:MetadataCheck){
    if(positive.status!=='verified_read_only')return 'not_tested';
    try{
      await read(outside+'/'+kind+'?$select=id&$top=1');
      return 'unexpected_access';
    }catch(error){return error instanceof GraphError&&error.status===403?'access_denied':metaStatus(error);}
  }
  const [mail,calendars]=await Promise.all([enumerate('mailFolders'),enumerate('calendars')]);
  const [mailOutside,calendarOutside]=await Promise.all([
    outsideScope('mailFolders',mail),outsideScope('calendars',calendars),
  ]);
  return {mail,calendars,mailOutside,calendarOutside};
}

/** The owner approved these three existing Inbox children, never the whole mailbox. */
export const approvedLeadFolders = [
  {key:'eventective',path:'Inbox / Eventective'},
  {key:'website',path:'Inbox / WebSite Leads'},
  {key:'weddingpro',path:'Inbox / Wedding Pro'},
] as const;
export type LeadFolderKey=(typeof approvedLeadFolders)[number]['key'];
type OutlookMetadata=Awaited<ReturnType<typeof discoverOutlookMetadata>>;
export type PreviewOutlookSelection={folders:Record<LeadFolderKey,string>;calendarId:string};
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=2048&&!/\s/.test(v);
export function parsePreviewSelection(value:unknown):PreviewOutlookSelection|null{
  if(!value||typeof value!=='object')return null;
  const v=value as Partial<PreviewOutlookSelection>;
  if(!v.folders||typeof v.folders!=='object'||!validId(v.calendarId))return null;
  const {eventective,website,weddingpro}=v.folders;
  if(![eventective,website,weddingpro].every(validId)||new Set([eventective,website,weddingpro]).size!==3)return null;
  return {folders:{eventective,website,weddingpro},calendarId:v.calendarId};
}
export function resolveApprovedLeadFolders(metadata:OutlookMetadata,env:DiscoveryEnv=process.env,selection?:PreviewOutlookSelection|null) {
  const isolated=metadata.mail.status==='verified_read_only'&&metadata.calendars.status==='verified_read_only'&&
    metadata.mailOutside==='access_denied'&&metadata.calendarOutside==='access_denied';
  const folders=approvedLeadFolders.map(folder=>{
    const matches=metadata.mail.entries.filter(row=>row.path===folder.path);
    return {...folder,id:matches.length===1?matches[0].id:null};
  });
  const complete=isolated&&!metadata.mail.truncated&&folders.every(folder=>folder.id)&&
    new Set(folders.map(folder=>folder.id)).size===folders.length;
  const primaryId=selection?.folders.weddingpro??env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID;
  const calendarId=selection?.calendarId??env.HORSEHEAD_GRAPH_CALENDAR_ID;
  const primaryMatch=Boolean(primaryId&&folders.find(folder=>folder.key==='weddingpro')?.id===primaryId);
  const allPinnedMatch=selection?folders.every(folder=>folder.id===selection.folders[folder.key]):true;
  const calendarMatch=Boolean(calendarId&&!metadata.calendars.truncated&&
    metadata.calendars.entries.some(row=>row.id===calendarId&&(!selection||row.isDefault===true)));
  return {isolated,folders,complete,primaryMatch,allPinnedMatch,calendarMatch,ready:complete&&primaryMatch&&allPinnedMatch&&calendarMatch};
}

/** Owner has approved the three exact Inbox children and the unique default contact calendar.
 * This returns a candidate only; a full probe must pass and the owner page must pin it once.
 * A stored selection is never replaced automatically.
 */
export function approvedPreviewSelection(metadata:OutlookMetadata,env:DiscoveryEnv=process.env):PreviewOutlookSelection|null{
  if(!outlookDiscoveryEnabled(env))return null;
  const resolved=resolveApprovedLeadFolders(metadata,env);
  const defaults=metadata.calendars.entries.filter(row=>row.isDefault===true);
  if(!resolved.complete||metadata.calendars.truncated||defaults.length!==1)return null;
  return parsePreviewSelection({folders:Object.fromEntries(resolved.folders.map(f=>[f.key,f.id])),calendarId:defaults[0].id});
}

type SampleClassifier=(item:Mail,key:LeadFolderKey)=>{source:string;email:string}|null;
type FolderProbe={key:LeadFolderKey;status:string;sampled:number;review:number;eligible:number;ignored:number;sources:Record<string,number>};
export async function probeOutlookLeadSources(metadata:OutlookMetadata, classify:SampleClassifier,
  read:DiscoveryReader=(url)=>graph<unknown>(url),env:DiscoveryEnv=process.env,selection?:PreviewOutlookSelection|null) {
  if(!outlookDiscoveryEnabled(env)) throw Error('Outlook probe disabled.');
  const resolved=resolveApprovedLeadFolders(metadata,env,selection);
  const target=base+'/users/'+encodeURIComponent(env.HORSEHEAD_GRAPH_MAILBOX!);
  const folders=await Promise.all(resolved.folders.map(async(folder):Promise<FolderProbe>=>{
    const check:FolderProbe={key:folder.key,status:'not_tested',sampled:0,review:0,eligible:0,ignored:0,sources:{}};
    if(!resolved.isolated||!resolved.complete||!resolved.allPinnedMatch||!folder.id)return check;
    try{
      // Bounded header-only sample; no body, raw header, sender, subject or message ID is returned or persisted.
      const params=new URLSearchParams({'$select':'id,subject,receivedDateTime,from,replyTo,isDraft,internetMessageHeaders',
        '$top':'10','$orderby':'receivedDateTime desc'});
      const raw=await read(target+'/mailFolders/'+encodeURIComponent(folder.id)+'/messages?'+params) as {value?:unknown};
      if(!Array.isArray(raw.value)||raw.value.length>10)throw Error('Invalid sample.');
      for(const item of raw.value){
        const result=classify(item as Mail,folder.key);
        check.sampled++;
        if(!result){check.ignored++;continue;}
        if(result.email)check.eligible++;else check.review++;
        check.sources[result.source]=(check.sources[result.source]??0)+1;
      }
      check.status='verified_read_only';
    }catch(error){check.status=metaStatus(error);check.sampled=check.review=check.eligible=check.ignored=0;check.sources={};}
    return check;
  }));
  let calendarStatus='not_tested';
  if(resolved.isolated&&resolved.calendarMatch)try{
    const start=new Date(),end=new Date(+start+7*86400000);
    const params=new URLSearchParams({startDateTime:start.toISOString(),endDateTime:end.toISOString(),'$select':'id,start,end,showAs,isCancelled','$top':'1'});
    const raw=await read(target+'/calendars/'+encodeURIComponent((selection?.calendarId??env.HORSEHEAD_GRAPH_CALENDAR_ID)!)+'/calendarView?'+params) as {value?:unknown};
    if(!Array.isArray(raw.value)||raw.value.length>1)throw Error('Invalid calendar sample.');
    calendarStatus='verified_read_only';
  }catch(error){calendarStatus=metaStatus(error);}
  return {folders,calendarStatus,primaryMatch:resolved.primaryMatch,calendarMatch:resolved.calendarMatch,
    ready:resolved.ready&&folders.every(f=>f.status==='verified_read_only')&&calendarStatus==='verified_read_only'};
}

// Report only bounded status codes. Never log folder IDs, user addresses, tokens,
// provider response bodies or messages. The same fail-closed gate remains authoritative.
export class OutlookScopeReviewError extends Error {
  readonly diagnostic:string;
  constructor(diagnostic:string){super('Approved Outlook folders or calendar did not match; review discovery.');this.diagnostic=diagnostic;}
}
export function outlookScopeDiagnostic(metadata:OutlookMetadata,selection?:PreviewOutlookSelection|null,env:DiscoveryEnv=process.env){
  const r=resolveApprovedLeadFolders(metadata,env,selection);
  const safe=(v:string)=>/^(verified_read_only|access_denied|unexpected_access|read_unavailable|not_tested|graph_http_[1-5][0-9]{2})$/.test(v)?v:'unknown';
  return ['mail='+safe(metadata.mail.status),'calendar='+safe(metadata.calendars.status),
    'mail_scope='+safe(metadata.mailOutside),'calendar_scope='+safe(metadata.calendarOutside),
    'folders_complete='+r.complete,'primary_match='+r.primaryMatch,'pins_match='+r.allPinnedMatch,
    'calendar_match='+r.calendarMatch,'ready='+r.ready].join('; ');
}
export async function previewLeadFolders() {
  let selection:PreviewOutlookSelection|null;
  try{selection=await (await import('./outlook-selection')).readPreviewSelection();}
  catch{throw new OutlookScopeReviewError('selection_unavailable');}
  const metadata=await discoverOutlookMetadata();
  const resolved=resolveApprovedLeadFolders(metadata,process.env,selection);
  if(!resolved.ready)throw new OutlookScopeReviewError(outlookScopeDiagnostic(metadata,selection));
  return resolved.folders.map(f=>({key:f.key,id:f.id!}));
}

/** Only metadata for a message already seen in one of the pinned folders. */
export async function threadActivity(id:string,received:Date,known?:string){
 if(!outlookDiscoveryEnabled())throw Error('Disabled');
 const message=known?{conversationId:known,internetMessageId:undefined}:await graph<Pick<Mail,'conversationId'|'internetMessageId'>>(
    mailbox()+'/messages/'+encodeURIComponent(id)+'?$select=conversationId,internetMessageId');
 const thread=message.conversationId;
 if(!thread||thread.length>512)throw Error('No conversation');
 const check=async(folder:'sentitems'|'inbox')=>{
   const field=folder==='sentitems'?'sentDateTime':'receivedDateTime';
   const params=new URLSearchParams({'$filter':"conversationId eq '"+thread.replaceAll("'","''")+"'",
     '$select':'id,conversationId,isDraft,'+field,'$top':'50'});
   const items=await list<{id:string;conversationId:string;isDraft:boolean;sentDateTime?:string;receivedDateTime?:string}>(
     mailbox()+'/mailFolders/'+folder+'/messages?'+params,200);
   return items.some(m=>m.id!==id&&m.conversationId===thread&&!m.isDraft&&Date.parse(m[field]??'')>=+received);
 };
 const stop=await check('sentitems')?'Staff replied':await check('inbox')?'Inbox reply':null;
 return {thread,mid:message.internetMessageId,stop};
}

export async function archivedReplies(folder:'inbox'|'sentitems',thread:string){
 if(!outlookDiscoveryEnabled()||!thread||thread.length>512)throw Error('Invalid thread');
 const params=new URLSearchParams({'$filter':"conversationId eq '"+thread.replaceAll("'","''")+"'",
 '$select':'id,conversationId,internetMessageId,hasAttachments,subject,body,receivedDateTime,from,isDraft','$top':'50'});
 const rows=await list<Mail>(mailbox()+'/mailFolders/'+folder+'/messages?'+params,200);
 if(rows.some(m=>m.conversationId!==thread))throw Error('Unexpected conversation');
 return rows;
}

export async function verifyEmptyDraft(event=false){
 if(process.env.VERCEL_ENV!=='preview'||outlookDiscoveryBlockers().length)return 'blocked';
 const nonce=crypto.randomUUID(),subject='Horsehead internal connection check '+nonce;
 let phase='setup';
 try{
 const url=event?(await calendar())+'/events':mailbox()+'/messages';
 token=undefined;
 const headers={Authorization:'Bearer '+await accessToken(),'Content-Type':'application/json'};
 const body=event?{subject,transactionId:nonce,showAs:'free',isReminderOn:false,attendees:[],start:{dateTime:'2020-01-02T12:00:00',timeZone:'UTC'},end:{dateTime:'2020-01-02T12:01:00',timeZone:'UTC'}}:{subject,body:{contentType:'Text',content:'Internal connection test only.'}};
 phase='create';
 const create=await fetch(url,{method:'POST',redirect:'error',headers,body:JSON.stringify(body)});
 if(!create.ok){
 const reason=await create.json().catch(()=>null);
 const code=String(reason?.error?.code||'');
 return 'create_'+create.status+(/^[A-Za-z0-9_]{1,60}$/.test(code)?'_'+code:'');
 }
 phase='read';
 const created=await create.json();
 if(!created.id||created.subject!==subject||(!event&&!created.isDraft))return 'review';
 const target=url+'/'+encodeURIComponent(created.id);
 const check=await graph<{subject:string;isDraft?:boolean;id:string;attendees?:unknown[];showAs?:string}>(target+'?$select=id,subject,'+(event?'attendees,showAs':'isDraft'));
 if(check.id!==created.id||check.subject!==subject||(event?check.attendees?.length!==0||check.showAs!=='free':!check.isDraft))return 'review';
 phase='cleanup';
 const remove=await fetch(target,{headers,method:'DELETE',redirect:'error'});
 if(remove.status!==204)return 'cleanup_'+remove.status;
 phase='recheck';
 const final=await fetch(target+'?$select=id',{headers,cache:'no-store',redirect:'error'});
 return final.status===404?'verified':'recheck_'+final.status;
 }catch(error){return phase+'_'+(error instanceof GraphError?error.status:'unknown')}
}

export async function lodgeDeliveryCheck(send:boolean){
 const email='contact@horseheadlakelodge.com';
 if(process.env.VERCEL_ENV!=='preview'||outlookDiscoveryBlockers().length||process.env.HORSEHEAD_GRAPH_MAILBOX?.toLowerCase()!==email)return 'blocked';
 const subject='Horsehead internal delivery check HHL-20261221';
 if(send){
 const r=await fetch(mailbox()+'/sendMail',{method:'POST',redirect:'error',signal:timeout(),headers:{Authorization:'Bearer '+await accessToken(),'Content-Type':'application/json'},body:JSON.stringify({saveToSentItems:true,message:{subject,body:{contentType:'HTML',content:'<h2>Horsehead Lake Lodge</h2><p>Internal delivery test from the lodge desk. No guest or reservation is involved. No reply needed.</p>'},toRecipients:[{emailAddress:{address:email}}]}})});
 if(!r.ok)return 'rejected_'+r.status;
 }
 const found=await Promise.all(['inbox','sentitems'].map(async folder=>{
 const data=await graph<{value:{id:string;subject:string;from?:Address;toRecipients?:Address[]}[]}>(mailbox()+'/mailFolders/'+folder+'/messages?'+new URLSearchParams({'$orderby':'receivedDateTime desc','$top':'50','$select':'id,subject,from,toRecipients'}));
 return data.value.some(m=>m.subject?.endsWith(subject)&&m.from?.emailAddress?.address?.toLowerCase()===email&&m.toRecipients?.some(a=>a.emailAddress?.address?.toLowerCase()===email));
 }));
 return found.every(Boolean)?'both_verified':found[1]?'sent_only':found[0]?'inbox_only':'pending';
}

export async function inviteLodgeManager(code:string){
 if(process.env.VERCEL_ENV!=='production'||process.env.HORSEHEAD_GRAPH_MAILBOX?.toLowerCase()!=='contact@horseheadlakelodge.com'||! /^[a-f0-9]{48}$/.test(code))return false;
 const result=await fetch(mailbox()+'/sendMail',{method:'POST',redirect:'error',signal:timeout(),headers:{Authorization:'Bearer '+await accessToken(),'Content-Type':'application/json'},body:JSON.stringify({saveToSentItems:true,message:{subject:'Set up your Horsehead Lake Lodge staff login',body:{contentType:'HTML',content:renderLodgeMail('invite','Hi Olivia,\n\nUse your Horsehead email address and the one-time code below to set your password. Choose at least 14 characters.\n\n'+code+'\n\nThis code expires in 24 hours. Keep it private. If you weren’t expecting this invitation, please check with Jake.').html},toRecipients:[{emailAddress:{address:'olivia@horseheadlakelodge.com'}}]}})});
 return result.status===202;
}
