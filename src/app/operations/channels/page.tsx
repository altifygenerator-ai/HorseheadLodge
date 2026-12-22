import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {allowed,refresh} from '@/lib/pms/pull';
import {redirect} from 'next/navigation';
import css from '../desk.module.css';
export const dynamic='force-dynamic';
export const metadata={title:'Calendar connections',robots:{index:false,follow:false}};
async function guard(){
 const s=await currentStaff();
 if(!allowed()||!s||s.role!=='owner'||s.email==='bootstrap')redirect('/operations');
}
async function save(f:FormData){
 'use server';
 await guard();
 const id=String(f.get('unit')),provider=String(f.get('channel'));
 const [existing]=await database()`select url from pms_private.lodge_feeds where resource_id=${id} and provider=${provider}`;
 if(!existing)redirect('/operations/channels');
 const url=String(f.get('url')||'').trim()||existing.url;
 const ok=url&&await refresh(id,provider,url,true);
 redirect('/operations/channels?result='+(ok?'ok':'review'));
}
export default async function Channels({searchParams}:{searchParams:Promise<{result?:string}>}){
 await guard();
 const {result}=await searchParams;
 const rows=await database()`select f.resource_id,u.name,provider,token,url is not null connected,problem,to_char(checked_at at time zone 'America/Chicago','Mon DD, YYYY HH24:MI') stamp,checked_at<now()-interval '45 minutes' stale from pms_private.lodge_feeds f join pms_private.desk_units u using(resource_id) order by u.name,provider`;
 const origin='https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1';
 return <div className={css.desk}><a href="/operations/calendar">← Calendar</a><h1>Calendar connections</h1>
 <p>Match the same property in both systems. Enter the channel’s export URL here. The return feed shares blocked nights only. Refreshes run with the Outlook scheduler.</p>
 <p className={css.warn}>Keep these links private. Exports are accessible to anyone with the link. Keep Hostaway connected until the final import and channel checks pass. Rates, payments and messages do not travel through iCal.</p>
 {result&&<p role="status">{result==='ok'?'Calendar checked and saved.':'Could not verify that feed. Previous dates were retained.'}</p>}
 {[...new Set(rows.map(r=>String(r.name)))].map(name=><details key={name}><summary>{name} · {rows.filter(r=>r.name===name&&r.connected&&!r.stale&&!r.problem).length} of 3 current</summary>
 {rows.filter(r=>r.name===name).map(r=><article key={r.provider}><h3>{r.provider}</h3><p>{r.problem?'Check feed':!r.connected?'Not connected':r.stale?'Refresh overdue':'Imported'} {r.stamp&&' · Last success '+r.stamp+' CT'}</p>
 <form action={save}><input type="hidden" name="unit" value={r.resource_id}/><input type="hidden" name="channel" value={r.provider}/><label>Channel export URL<input name="url" type="url" required={!r.connected} placeholder={r.connected?'Leave blank to refresh':'https://…'} autoComplete="off"/></label><button>Check and import</button></form>
 <details><summary>Private PMS export link</summary>{origin?<input aria-label="Private calendar link" readOnly style={{width:'100%'}} value={origin+'/lodge-calendar/'+r.token+'.ics'}/>:<p>Branch address unavailable</p>}</details></article>)}</details>)}</div>
}
