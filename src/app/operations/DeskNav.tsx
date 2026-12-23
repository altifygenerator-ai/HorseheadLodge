'use client';
import {usePathname,useSearchParams} from 'next/navigation';
import {useEffect,useState} from 'react';
import {staffLogout} from './actions';
import SmsAlertBadge from './sms-handoff/AlertBadge';
export default function DeskNav({name,owner,manager,preview}:{name:string;owner:boolean;manager:boolean;preview:boolean}){
 const path=usePathname(),params=useSearchParams(),[open,setOpen]=useState(false);
 const current=path==='/operations'?params.get('tab')||'home':path.split('/')[2];
 const links:Record<string,string>={home:'Overview',...(preview?{calendar:'Calendar',stays:'Lodging'}:{}),events:'Weddings & events',tours:'Tours',inquiries:'Inquiries',...(manager?{history:'Inbox',...(preview?{contacts:'Contacts'}:{})}:{}),invoices:'Accounting',...(manager?{results:'Reports'}:{}),...(preview?{team:'Tasks'}:{}),...(owner?{tools:'Settings'}:{})};
 useEffect(()=>{
 function check(e:SubmitEvent){
 const b=e.submitter;
 if(b&&/^(release restriction|release venue hold|save local restriction|revoke access|release group|remove hours|close inquiry|delete|remove access)/i.test(b.textContent?.trim()||'')&&!window.confirm((b.textContent||'Continue')+'?')){e.preventDefault();e.stopPropagation();return}
 if(b&&!e.defaultPrevented){b.setAttribute('aria-busy','true');setTimeout(()=>b.removeAttribute('aria-busy'),3500)}
 }
 document.addEventListener('submit',check,true);return()=>document.removeEventListener('submit',check,true)
 },[]);
 return <div className="mast" data-width={owner&&preview?params.get("layout"):undefined} onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
 <div className="rail"><a className="signature" href="/operations">Horsehead <span>Lake Lodge</span></a>
 {preview&&<form action="/operations" className="lookup"><input type="hidden" name="tab" value="search"/><input name="q" type="search" defaultValue={params.get('q')||''} required maxLength={120} aria-label="Search lodge records" placeholder="Guest, invoice or message"/><button>Search</button></form>}
 {preview&&<a href="/operations?tab=home#attention">Alerts</a>}{manager&&preview&&<SmsAlertBadge/>}
 <form action={staffLogout}><span>{name} {preview?' · Staff desk':''}</span><button>Sign out</button></form>
 <button className="menu" aria-expanded={open} aria-controls="desk-links" onClick={()=>setOpen(!open)}>Menu</button></div>
 <nav id="desk-links" aria-label="Lodge departments" data-open={open}>{Object.entries(links).map(([k,l])=><a key={k} aria-current={current===k?'page':undefined} href={'/operations'+(k==='contacts'?(owner?'/team#contacts':'?tab=history#history'):k==='team'?'/team#tasks':['calendar','stays'].includes(k)?'/'+k:'?tab='+k)}>{l}</a>)}</nav></div>
}
