import {database} from '@/lib/venue/db';
import css from './desk.module.css';

export default async function Agenda({full=false}:{full?:boolean}){
 const sql=database();
 const rows=await sql`with upcoming as (
 select *,dense_rank() over(order by starts_at) as pos from pms_private.lodge_agenda where ends_at>now()
 ) select name,origin,note,pos::int as slot,
 to_char(starts_at at time zone 'America/Chicago','FMDay, Mon FMDD, YYYY') as day,
 to_char(starts_at at time zone 'America/Chicago','FMHH12:MI AM') as at_time,
 to_char(ends_at at time zone 'America/Chicago','FMHH12:MI AM') as until_time,
 count(*) over(partition by starts_at)::int as n
 from upcoming where pos<=${full?100:4} order by starts_at,name`;
 return <div className={css.agenda}>
 <h2>{full?'Tour schedule':'Coming up'}</h2>
 <small>Central time · {full?'Next 100 time slots':'Next four time slots'}</small>
 {!rows.length&&<p>No upcoming appointments.</p>}
 {rows.map((r,i)=><div key={i}>
 {rows[i-1]?.day!==r.day&&<h3>{r.day}</h3>}
 {rows[i-1]?.slot!==r.slot&&<div className={css.time}>{r.at_time}{r.n>1&&<span>Review {r.n} entries</span>}</div>}
 <div className={css.person}><strong>{r.note==='Unlinked busy time'?'Outlook busy time':'Tour · '+(r.name||'Guest name missing')}</strong>
 <small>Until {r.until_time} · {r.origin} · {r.note}</small></div>
 </div>)}
 {!full&&<a href="/operations?tab=tours">Review tours →</a>}
 </div>
}
