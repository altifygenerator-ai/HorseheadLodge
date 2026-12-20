'use client';
import {useState,useRef,useEffect} from 'react';
export type Entry={unit:string;start:string;end:string;label:string;type:string;guest:string;source:string;status:string;paid:string|null;balance:string|null;ref:string};
const display=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const amount=(v:string|null)=>v==null?'Unverified':Number(v).toLocaleString('en-US',{style:'currency',currency:'USD'});
export default function Timeline({units,items,days,today,focusDay}:{focusDay:string;units:{id:string;name:string}[];items:Entry[];days:string[];today:string}){
 const [q,setQ]=useState(''),[unit,setUnit]=useState(''),[type,setType]=useState(''),[src,setSrc]=useState(''),[status,setStatus]=useState(''),[pick,select]=useState<Entry|null>(null);
 const modal=useRef<HTMLDialogElement>(null);
 const conflict=(a:Entry)=>items.some(b=>a!==b&&a.unit===b.unit&&a.start<b.end&&a.end>b.start);
 const choices=(label:string,v:string,set:(s:string)=>void,values:string[])=><label>{label}<select value={v} onChange={e=>set(e.target.value)}><option value="">All</option>{Array.from(new Set(values.filter(Boolean))).sort().map(x=><option key={x}>{x}</option>)}</select></label>;
 const visible=items.filter(a=>(!unit||a.unit===unit)&&(!type||a.type===type)&&(!src||a.source===src)&&(!status||a.status===status)&&[a.guest,a.ref,a.label].join(' ').toLowerCase().includes(q.toLowerCase().trim()));
 const track=useRef<HTMLDivElement>(null);
 const width=days.length===1?310:days.length<=7?140:94;
 useEffect(()=>{if(track.current)track.current.scrollLeft=Math.max(0,days.indexOf(focusDay)-1)*width},[days,focusDay,width]);
 return <><div className="filters"><label>Guest or stay<input type="search" value={q} onChange={e=>setQ(e.target.value)}/></label>
 <label>Space<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="">All properties</option>{units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
 {choices('Type',type,setType,items.map(a=>a.type))}{choices('Source',src,setSrc,items.map(a=>a.source))}{choices('Status',status,setStatus,items.map(a=>a.status))}
 <button onClick={()=>{setQ('');setUnit('');setType('');setSrc('');setStatus('')}}>Clear</button></div>
 <p>{visible.length} of {items.length} entries · Select a stay or block for details. Blank nights need verification.</p>
 <div className="track" ref={track} tabIndex={0} role="region" aria-label="Lodge property timeline">
 <div style={{minWidth:135+width*days.length}}>
 <div className="trackrow dates"><b>Space</b>{days.map(d=><a key={d} aria-current={d===today?'date':undefined} href={'?day='+d+'&view=day'}>{new Date(d+'T12:00Z').toUTCString().slice(0,3)} {d.slice(-2)}</a>)}</div>
 {units.filter(u=>!unit||unit===u.id).map(u=>{
 const lanes:string[]=[];
 const bars=visible.filter(a=>a.unit===u.id).sort((a,b)=>a.start.localeCompare(b.start)).map((a,i)=>{
 const start=days.findIndex(d=>d>=a.start),end=days.findIndex(d=>d>=a.end);
 if(start<0||a.end<=days[0])return null;
 let lane=lanes.findIndex(d=>d<=a.start);if(lane<0)lane=lanes.length;lanes[lane]=a.end;
 const review=conflict(a),title=(review?'Overlap · ':'')+(a.guest||a.label)+' · '+display(a.start)+' – '+(a.status==='Paused'?'until reopened':display(a.end))+' · '+a.source;
 return <button key={i} title={title} aria-label={u.name+' · '+title} data-type={review?'Overlap':a.type} onClick={()=>{select(a);modal.current?.showModal()}} style={{gridColumn:(start+1)+' / '+((end<0?days.length:end)+1),gridRow:lane+1}}>
 <strong>{review?'Overlap · ':''}{a.guest||a.label}</strong><span>{a.type} · {a.source} · {a.status==='Paused'?'Until reopened':display(a.start)+' – '+display(a.end)}</span></button>
 });
 return <div className="trackrow" key={u.id}><b>{u.name}</b><div className="lanes" style={{gridTemplateColumns:'repeat('+days.length+',minmax(0,1fr))'}}>
 {days.map((d,i)=><div key={d} aria-current={d===today?'date':undefined} style={{gridColumn:i+1,gridRow:'1 / span '+Math.max(1,lanes.length)}}/>)}{bars}</div></div>
 })}
 </div></div>
 <dialog ref={modal} aria-label="Calendar entry"><button style={{float:'right'}} onClick={()=>modal.current?.close()}>Close</button>
 {pick&&<><h2>{pick.guest||pick.label}</h2><p>{units.find(u=>u.id===pick.unit)?.name}</p>{conflict(pick)&&<p role="alert">Multiple records cover this space. Verify dates before editing.</p>}
 <dl>{Object.entries({'Dates':pick.status==='Paused'?pick.start+' until reopened':pick.start+' through '+pick.end+' (departure excluded)','Type':pick.type,'Status':pick.status,'Source':pick.source,...(pick.ref?{'Imported paid':amount(pick.paid),'Imported balance':amount(pick.balance)}:{})}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
 {pick.ref&&<a href={'/operations/stays?ref='+encodeURIComponent(pick.ref)}>Review reservation →</a>}
 {pick.guest&&<p><a href={'/operations?tab=history&q='+encodeURIComponent(pick.guest)}>Find correspondence</a></p>}</>}</dialog></>
}
