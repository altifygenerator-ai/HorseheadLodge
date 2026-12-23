'use client';
import {useState} from 'react';
type Row=Record<string,string>;
const usd=(v:number)=>v.toLocaleString('en-US',{style:'currency',currency:'USD'});
const days=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
function csv(x:string){return '"'+(/^[\s]*[=+@-]/.test(x)?"'":'')+x.replace(/"/g,'""')+'"'}
export default function Reports({stays,bills,stamp,blocks}:{blocks:Row[];stays:Row[];bills:Row[];stamp:string}){
 const [view,V]=useState('Property nights'),[from,F]=useState(stamp),[to,T]=useState(new Date(Date.parse(stamp)+30*86400000).toISOString().slice(0,10)),[unit,U]=useState(''),[guest,G]=useState(''),[sort,S]=useState(0),[desc,D]=useState(false);
 const accounting=view==='Invoice register',schedule=view==='Guest schedule',channel=view==='Booking channels';
 const valid=!!from&&!!to&&to>=from&&days(from,to)<=730;
 const end=valid?new Date(Date.parse(to)+86400000).toISOString().slice(0,10):'';
 const matches=(x:string)=>String(x||'').toLowerCase().includes(guest.trim().toLowerCase());
 const filtered=stays.filter(s=>valid&&s.arrival<end&&s.departure>from&&matches(s.guest)&&(!unit||s.unit===unit));
 const invoices=bills.filter(b=>valid&&b.due>=from&&b.due<=to&&matches(b.customer));
 const head=accounting?['Due','Invoice','Customer','Invoiced USD','Open USD']:schedule?['Arrival','Departure','Guest','Space','Channel']:channel?['Channel','Stays','Booked unit nights']:['Property','Stays','Booked nights','Calendar nights','Booked share','Wedding nights','Complimentary','Owner use','Maintenance','Other blocks','Unverified nights'];
 const groups=new Map<string,Row[]>();
 if(!channel)for(const s of stays)if(!unit||s.unit===unit)groups.set(s.unit,[]);
 for(const s of filtered){const k=channel?s.channel:s.unit;groups.set(k,[...(groups.get(k)||[]),s])}
 const data:string[][]=accounting?invoices.map(b=>[b.due,b.doc,b.customer||'—',b.total,b.open_balance]):schedule?filtered.map(s=>[s.arrival,s.departure,s.guest||'—',s.unit,s.channel]):Array.from(groups,([k,a])=>{
 const nights=new Set<string>();for(const s of a)for(let n=Math.max(Date.parse(from),Date.parse(s.arrival));n<Math.min(Date.parse(end),Date.parse(s.departure));n+=86400000)nights.add(s.unit+n);
 const period=valid?days(from,end):0;
 const other=[0,0,0,0,0,0];
 if(!channel&&valid&&!guest.trim()){
 const relevant=blocks.filter(b=>b.unit===k&&b.a<end&&b.b>from);
 for(let n=Date.parse(from);n<Date.parse(end);n+=86400000){
 if(nights.has(k+n))continue;
 const allMatches=relevant.filter(b=>Date.parse(b.a)<=n&&Date.parse(b.b)>n);
 const independent=allMatches.filter(b=>b.reason!=='Hostaway current block');
 const matches=independent.length?independent:allMatches.slice(0,1);
 const index=['Wedding package','Complimentary stay','Owner use','Maintenance'].indexOf(matches[0]?.reason);
 other[!matches.length?5:matches.length===1&&index>=0?index:4]++;
 }
 }

 return [k,String(a.length),String(nights.size),...(channel?[]:[String(period),(100*nights.size/period).toFixed(1)+'%',...other.map(n=>guest.trim()?'—':String(n))])]
 });
 data.sort((a,b)=>{const x=a[sort],y=b[sort];const gap=Number(x.replace('%',''))-Number(y.replace('%',''));return (desc?-1:1)*(Number.isNaN(gap)?x.localeCompare(y):gap)});
 const total=accounting?invoices.length+(invoices.length===1?' invoice · ':' invoices · ')+usd(invoices.reduce((n,b)=>n+Number(b.total),0))+' invoiced · '+usd(invoices.reduce((n,b)=>n+Number(b.open_balance),0))+' open':filtered.length+' stays intersect this period';
 function download(){
 const records=[['Horsehead Lake Lodge',view],['Generated CT',stamp],['From',from,'Through',to],['Property',accounting?'All':unit||'All','Search',guest], [total],head,...data];
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\ufeff'+records.map(row=>row.map(csv).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));link.download='Horsehead-'+view+'-'+from+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000)
 }
 return <section className="report"><div className="filters">
 <label>Report<select value={view} onChange={e=>{V(e.target.value);S(0);D(false)}}>{['Property nights','Guest schedule','Booking channels','Invoice register'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>From<input type="date" value={from} onChange={e=>F(e.target.value)}/></label><label>Through<input type="date" value={to} onChange={e=>T(e.target.value)}/></label>
 {!accounting&&<label>Property<select value={unit} onChange={e=>U(e.target.value)}><option value="">All properties</option>{Array.from(new Set(stays.map(s=>s.unit))).sort().map(x=><option key={x}>{x}</option>)}</select></label>}
 <label>Guest or customer<input type="search" value={guest} onChange={e=>G(e.target.value)}/></label><button disabled={!valid} onClick={download}>Export CSV</button><button disabled={!valid} onClick={()=>window.print()}>Print</button></div>
 {!valid?<p role="alert">Choose a date range of up to 731 days.</p>:<><h2>{view} · {from} – {to}</h2><p>Generated {stamp} CT · {accounting?'QuickBooks import by due date. Invoiced totals are not receipts.':'December 18 Hostaway reservation snapshot supplemented by current channel blocks. Booked share uses all calendar nights. Reservations take precedence over closures. Wedding and complimentary nights add no separate revenue. Holds and pauses count as blocks. Unverified nights are not confirmed availability. Clear the guest filter for closure counts.'}</p>
 <strong>{total}</strong>{guest&&<p>Filtered by {guest}</p>}{!accounting&&unit&&<p>Property · {unit}</p>}
 <div className="ledger"><table><thead><tr>{head.map((h,i)=><th key={h} aria-sort={i===sort?desc?'descending':'ascending':'none'}><button onClick={()=>{S(i);D(i===sort?!desc:false)}}>{h}{sort===i?desc?' ↓':' ↑':''}</button></th>)}</tr></thead><tbody>{data.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{accounting&&j>=3?usd(Number(v)):v}</td>)}</tr>)}</tbody></table></div>
 {!data.length&&<p>No matching records for this period.</p>}</>}</section>
}
