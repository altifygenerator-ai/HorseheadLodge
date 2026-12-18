type Address = { emailAddress?: { address?: string; name?: string } };
export type Mail = {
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
export const calendarConfigured = () => graphConfigured() && Boolean(process.env.HORSEHEAD_GRAPH_CALENDAR_ID);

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

async function graph<T = undefined>(url: string, method = 'GET', body?: object): Promise<T> {
  const endpoint = new URL(url, base + '/');
  if (endpoint.origin !== 'https://graph.microsoft.com') throw new Error('Invalid Graph pagination origin.');
  if(process.env.VERCEL_ENV==='preview'&&method!=='GET')throw new Error('Outlook writes disabled in preview.');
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
const calendar = () => mailbox() + '/calendars/' + encodeURIComponent(process.env.HORSEHEAD_GRAPH_CALENDAR_ID!);

async function list<T>(url: string, limit: number) {
  const results: T[] = [];
  let next: string | undefined = url;
  while (next && results.length < limit) {
    const page: { value: T[]; '@odata.nextLink'?: string } = await graph(next);
    results.push(...page.value);
    next = page['@odata.nextLink'];
  }
  if (next) throw new Error('The Graph result exceeded the configured limit.');
  return results;
}

export async function inbox(since: Date) {
  const folder = process.env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID;
  if (!folder) throw new Error('An Outlook inquiry folder is required.');
  const params = new URLSearchParams({
    '$filter': 'receivedDateTime ge ' + since.toISOString(),
    '$select': 'id,subject,body,receivedDateTime,from,replyTo,isDraft,internetMessageHeaders',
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
  const items = await list<Busy>(calendar() + '/calendarView?' + params, 1000);
  const utc = (s: string) => new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s : s + 'Z');
  return items.filter(e => !e.isCancelled && e.showAs !== 'free')
    .map(e => ({ id:e.id, start: utc(e.start.dateTime), end: utc(e.end.dateTime) }));
}

export async function projectTour(tour: { id: string; starts_at: Date; ends_at: Date }) {
  return graph<{ id: string }>(calendar() + '/events', 'POST', {
    subject: 'Horsehead Lake Lodge tour',
    start: { dateTime: tour.starts_at.toISOString().slice(0, -1), timeZone: 'UTC' },
    end: { dateTime: tour.ends_at.toISOString().slice(0, -1), timeZone: 'UTC' },
    showAs: 'busy',
    transactionId: tour.id,
  });
}

export async function removeTour(id: string) {
  try {
    await graph(mailbox() + '/events/' + encodeURIComponent(id), 'DELETE');
  } catch (error) {
    if (!(error instanceof GraphError && error.status === 404)) throw error;
  }
}

export async function createDraft(to: string, subject: string, text: string, replyToId?: string) {
  const drafts = mailbox() + '/messages';
  const content = {
    body: { contentType: 'Text', content: text },
    toRecipients: [{ emailAddress: { address: to } }],
  };
  if (!replyToId) return graph<{ id: string }>(drafts, 'POST', { subject, ...content });
  const original = drafts + '/' + encodeURIComponent(replyToId);
  const draft = await graph<{ id: string }>(original + '/createReply', 'POST', { message: content });
  return draft;
}

export async function sendDraft(id: string) {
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

export async function findTourEvents(start:Date,end:Date) {
  if(!calendarConfigured())throw Error('Calendar is not authorized.');
  const params=new URLSearchParams({startDateTime:start.toISOString(),endDateTime:end.toISOString(),
    '$select':'id,subject,start,end,isCancelled,showAs','$top':'100'});
  const items=await list<Busy&{subject?:string}>(calendar()+'/calendarView?'+params,1000);
  const utc=(s:string)=>new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(s)?s:s+'Z');
  return items.filter(e=>!e.isCancelled).map(e=>({id:e.id,subject:e.subject??'',start:utc(e.start.dateTime),end:utc(e.end.dateTime)}));
}

/** Explicit owner diagnostics; never fetch messages or event bodies. */
type DiscoveryEnv = Record<string,string|undefined>;
type MetadataRow = { id:string; name:string; path:string; isDefault?:boolean; children?:number };
type MetadataCheck = {status:string; entries:MetadataRow[]; truncated:boolean};
type DiscoveryReader = (url:string)=>Promise<unknown>;
export const outlookDiscoveryEnabled = (env:DiscoveryEnv=process.env) =>
  env.VERCEL_ENV==='preview' && env.VERCEL_GIT_COMMIT_REF==='feature/horsehead-staging-integration' &&
  env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='false' && env.NEXT_PUBLIC_SITE_LIVE==='false' &&
  env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false' && env.HORSEHEAD_SEND_MODE==='shadow' &&
  env.HORSEHEAD_GRAPH_MAILBOX?.toLowerCase()==='contact@horseheadlakelodge.com' &&
  env.HORSEHEAD_GRAPH_TENANT_ID==='bd4a9c8b-6d3f-4fd7-ae85-6ab54fed4cda' &&
  env.HORSEHEAD_GRAPH_CLIENT_ID==='2c5f7215-d79c-4c86-abfb-e8aac43333d5' &&
  Boolean(env.HORSEHEAD_GRAPH_CLIENT_SECRET);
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
