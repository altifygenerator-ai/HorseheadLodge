import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {currentStaff,productionDesk} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {previewShadowAllowed} from '@/lib/venue/outlook-shadow';

export const dynamic='force-dynamic';
export const metadata:Metadata={title:'CRM source reconciliation',robots:{index:false,follow:false}};

export default async function Contacts({searchParams}:{searchParams:Promise<{q?:string,id?:string}>}){
 const s=await currentStaff();
 if(!s||s.email==='bootstrap'||s.role!=='owner'||(!productionDesk()&&(!previewShadowAllowed()||process.env.VERCEL_GIT_COMMIT_REF!=='feature/horsehead-staging-integration')))redirect('/operations');
 const sql=database(),p=await searchParams,q=String(p.q||'').trim().slice(0,80),
 id=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(p.id||'')?p.id:undefined;
 const installed=await sql`select to_regclass('pms_private.crm_customer_source') is not null as ready`;
 if(!installed[0]?.ready)return <section className="content-width venue-tool" style={{paddingBlock:48}}><a href="/operations/team">← Team desk</a><h1>CRM source reconciliation</h1><p>Source reconciliation is not installed yet.</p></section>;
 const counts=await sql`select (select count(*) from pms_private.crm_customer_source)::int as records,
 (select count(distinct customer_id) from pms_private.crm_customer_source)::int as profiles,
 (select count(*) from pms_private.crm_customer_source where source_kind='hostaway_stay')::int as stays,
 (select count(*) from pms_private.inquiry where stage='review' and source_account='outlook_review' and customer_id is null)::int as pending_mail,
 (select count(*) from pms_private.tour where source='venuex_review' and customer_id is null)::int as pending_tours`;
 const customers=await sql`select c.id,c.name,count(m.source_id)::int records,
 bool_or(m.evidence='corroborated') as corroborated
 from pms_private.customer c left join pms_private.crm_customer_source m on m.customer_id=c.id
 where strpos(lower(concat_ws(' ',c.name,c.email,c.phone)),lower(${q}))>0 or exists(
  select 1 from pms_private.crm_customer_source sm
  left join public.venue_legacy_leads sl on sm.source_kind='venuex_lead' and sl.legacy_key=sm.source_id
  left join pms_private.reservation sr on sm.source_kind='hostaway_stay' and sr.id::text=sm.source_id
  left join pms_private.ha_archive sh on sh.id=sr.external_id
  where sm.customer_id=c.id and strpos(lower(concat_ws(' ',sl.name,sl.email,sl.phone_raw,sh.guest,sh.email,sh.phone)),lower(${q}))>0
 )
 group by c.id,c.name order by lower(c.name),c.id limit 30`;
 const chosen=id?await sql`select id,name from pms_private.customer where id=${id}::uuid`:[];
 const sources=chosen.length?await sql`select m.source_kind,m.source_id,m.evidence,l.source_raw,l.stage_raw,l.inquiry_date::text as day,
 r.external_id stay_ref,coalesce(l.email,h.email) source_email,coalesce(l.phone_raw,h.phone) source_phone from pms_private.crm_customer_source m
 left join public.venue_legacy_leads l on m.source_kind='venuex_lead' and l.legacy_key=m.source_id
 left join pms_private.reservation r on m.source_kind='hostaway_stay' and r.id::text=m.source_id
 left join pms_private.ha_archive h on h.id=r.external_id
 where m.customer_id=${id??null}::uuid order by m.source_kind,m.source_id`:[];
 const tours=chosen.length?await sql`select source,status,to_char(starts_at at time zone 'America/Chicago','YYYY-MM-DD HH24:MI') as starts from pms_private.tour where customer_id=${id??null}::uuid order by starts_at desc`:[];
 const c=counts[0];
 return <section className="content-width venue-tool" style={{paddingBlock:48,overflowWrap:'anywhere'}}>
 <a href="/operations/team">← Team desk</a><h1>CRM source reconciliation</h1>
 <p>Read-only review. Source-bound provisional profiles are not verified distinct people. Imported identity evidence does not authorize communications.</p>
 <p>{c.records} source records · {c.profiles} provisional profiles · {c.stays} linked stay sources</p>
 <h2>Needs review</h2><p>{c.pending_mail} Outlook captures without a verified customer · {c.pending_tours} historic tours without a verified customer.</p>
 <p><a href="/operations/team#weddings">Review wedding history</a> · <a href="/operations?tab=history">Find original email</a></p>
 <form><input aria-label="Search profiles" name="q" placeholder="Name, email or phone" defaultValue={q}/><button>Search</button></form>
 <p>Up to 30 results. Uncertain matches are intentionally not merged.</p>
 {customers.map(row=><p key={row.id}><a href={'?q='+encodeURIComponent(q)+'&id='+encodeURIComponent(row.id)+'#profile'}>{row.name}</a> · {row.records?row.corroborated?'Corroborated source group':'Source-bound provisional':'Native profile'} · {row.records} sources</p>)}
 {chosen.length>0&&<div id="profile"><h2>{chosen[0].name}</h2><h3>Source evidence</h3>
 {!sources.length&&<p>No imported source associations.</p>}
 {sources.map(row=><p key={row.source_kind+':'+row.source_id}>{row.source_kind} · {row.evidence} {row.day&&' · '+row.day} {row.source_raw&&' · '+row.source_raw} {row.stage_raw&&' · '+row.stage_raw} {row.stay_ref&&<a href={'/operations/stays?ref='+encodeURIComponent(row.stay_ref)}>Open original stay</a>}{(row.source_email||row.source_phone)&&<small><br/>Imported, unverified source contact: {row.source_email||'No email'} · {row.source_phone||'No phone'}</small>}</p>)}
 <h3>Tours</h3>{tours.length?tours.map((row,i)=><p key={i}>{row.starts} CT · {row.status} · {row.source}</p>):<p>No linked tours.</p>}
 </div>}
 </section>;
}
