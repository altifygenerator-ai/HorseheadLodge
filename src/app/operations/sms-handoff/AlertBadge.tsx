'use client';
import {useEffect,useState} from 'react';
export default function SmsAlertBadge(){
 const [pending,setPending]=useState<number|null>(null);
 useEffect(()=>{
  let active=true,checking=false;
  async function refresh(){
   if(checking)return;
   checking=true;
   try{
    const res=await fetch('/operations/sms-handoff/count',{cache:'no-store'});
    if(!active)return;
    if(!res.ok){setPending(null);return;}
    const data=await res.json();
    if(active)setPending(data.installed&&Number.isInteger(data.pending)?data.pending:null);
   }catch{if(active)setPending(null);}
   finally{checking=false;}
  }
  void refresh();
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},15000);
  document.addEventListener('visibilitychange',refresh);
  return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
 },[]);
 if(pending===null)return null;
 return <a href="/operations/sms-handoff" aria-live="polite">Guest texts {pending>0&&<strong>· {pending} new</strong>}</a>;
}
