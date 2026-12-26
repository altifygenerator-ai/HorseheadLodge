import {coexistenceRequested} from '@/lib/venue/public-shadow-policy.mjs';
import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {allowed,refresh} from '@/lib/pms/pull';
import {pinnedCalendarReadAllowed,channelSourceEditAllowed} from '@/lib/pms/calendar.mjs';
import {redirect} from 'next/navigation';
import css from '../desk.module.css';
export const dynamic='force-dynamic';
export const metadata={title:'Calendar connections',robots:{index:false,follow:false}};
async function guard(write=false,provider?:string){
 const s=await currentStaff();
 if(!(write?(provider?channelSourceEditAllowed(provider):allowed()):pinnedCalendarReadAllowed())||!s||s.role!=='owner'||s.email==='bootstrap')redirect('/operations');
}
import {parseCalendar,validFeed,transitionProvider} from '@/lib/pms/feed';
async function compare(f:FormData){
 'use server';
 await guard(true);
 let result='review';
 try{
 const unit=String(f.get('unit'));
 const r=await fetch(validFeed('Find A Place',String(f.get('general'))),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error();
 const raw=await r.text();
 if(raw.length>2000000)throw Error();
 const rows=parseCalendar(raw);
 const [a]=await database()`with days as (select generate_series((now() at time zone 'America/Chicago')::date, (now() at time zone 'America/Chicago')::date+1095,'1 day')::date d),
 ext as (select x.start::date a,x.end::date b from jsonb_to_recordset(${JSON.stringify(rows)}::text::jsonb) as x("start" text,"end" text)),
 desk as (select start_date a,end_date b from pms_private.lodge_export where resource_id=${unit} and provider<>'Find A Place' union all select first_day,last_day from pms_private.lodge_busy where resource_id=${unit} and provider<>'Find A Place' union all select arrival,coalesce(departure,current_date+1096) from pms_private.desk_closed where resource_id=${unit}),
 diff as (select d,exists(select from ext where d>=a and d<b) e,exists(select from desk where d>=a and d<b) p from days)
 select count(*) filter(where e and p) same,count(*) filter(where e and not p) missing,count(*) filter(where p and not e) extra,min(d) filter(where e<>p) first from diff`;
 result='Dates compared for '+unit+' over three years. Shared blocked nights '+a.same+'. Find A Place only '+a.missing+'. PMS only '+a.extra+'.'+(a.first?' First difference '+String(a.first).slice(0,15):'');
 }catch{}
 redirect('/operations/channels?result='+encodeURIComponent(result));
}
async function save(f:FormData){
 'use server';
 const id=String(f.get('unit')),provider=String(f.get('channel'));
 await guard(true,provider);
 if(f.get('verified')!=='yes')redirect('/operations/channels?result=review');
 const [existing]=await database()`select url from pms_private.lodge_feeds where resource_id=${id} and provider=${provider}`;
 if(!existing||provider===transitionProvider)redirect('/operations/channels');
 const url=String(f.get('url')||'').trim()||existing.url;
 const ok=url&&await refresh(id,provider,url,true,existing.url??null);
 redirect('/operations/channels?result='+(ok?'ok':'review'));
}
export default async function Channels({searchParams}:{searchParams:Promise<{result?:string}>}){
 await guard();
 const {result}=await searchParams;
 const rows=await database()`select f.resource_id,u.name,provider,token,url is not null connected,problem,to_char(checked_at at time zone 'America/Chicago','Mon DD, YYYY HH24:MI') stamp,checked_at<now()-interval '45 minutes' stale from pms_private.lodge_feeds f join pms_private.desk_units u using(resource_id) order by u.name,provider`;
 const origin='https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1';
 return <div className={css.desk}><a href="/operations/calendar">← Calendar</a><h1>Calendar connections</h1>
 <p>{coexistenceRequested()?'Existing source feeds remain read-only in public shadow mode. New connections require separately approved setup.':allowed()?'Match the same property in both systems. Enter the channel’s export URL here. The return feed shares blocked nights only.':'Production staff desk: owner-controlled Airbnb and Vrbo setup is available but no new channel is connected until you submit a verified listing URL. Existing temporary and Find A Place feeds remain unchanged.'} Refreshes run with the Outlook scheduler.</p>
 <p className={css.warn}>A calendar link only synchronizes unavailable dates. Verify the provider's reciprocal import and the correct listing manually before cutover. Keep these links private. Exports are accessible to anyone with the link. Keep Hostaway connected until the final import and channel checks pass. Rates, payments and messages do not travel through iCal.</p>
 {result&&<p role="status">{result.startsWith('Dates compared for ')?result:result==='ok'?'Calendar checked and saved.':'Could not verify that feed. Previous dates were retained.'}</p>}
 {[...new Set(rows.map(r=>String(r.name)))].map(name=><details key={name}><summary>{name} · {rows.filter(r=>r.name===name&&r.connected&&r.stamp&&!r.stale&&!r.problem).length} of {rows.filter(r=>r.name===name).length} current</summary>
 {rows.filter(r=>r.name===name).map(r=><article key={r.provider}><h3>{r.provider}</h3><p>{r.problem?'Check feed':!r.connected?'Not connected':!r.stamp?'Needs first successful check':r.stale?'Refresh overdue':'Imported'} {r.stamp&&' · Last success '+r.stamp+' CT'}</p>
 {r.provider===transitionProvider?<p>Temporary Hostaway read-only import, provisioned from the existing verified source. No return feed or outbound changes.</p>:channelSourceEditAllowed(String(r.provider))?<form action={save}><input type="hidden" name="unit" value={r.resource_id}/><input type="hidden" name="channel" value={r.provider}/><label>Channel export URL<input name="url" type="url" required={!r.connected} placeholder={r.connected?'Leave blank to refresh':'https://…'} autoComplete="off"/></label><label><input type="checkbox" name="verified" value="yes" required/> I verified this calendar belongs to the selected cabin and channel.</label><button>Check and import</button></form>:null}
 {allowed()&&r.provider==='Find A Place'&&<form action={compare}><input type="hidden" name="unit" value={r.resource_id}/><label>General export for comparison<input type="url" name="general" required autoComplete="off"/></label><button>Compare nights</button></form>}
 {channelSourceEditAllowed(String(r.provider))&&<details><summary>Private PMS export link</summary>{origin?<input aria-label="Private calendar link" readOnly style={{width:'100%'}} value={origin+'/lodge-calendar/'+r.token+'.ics'}/>:<p>Branch address unavailable</p>}</details>}</article>)}</details>)}</div>
}
