'use client';
import {useState} from 'react';
export default function Concierge({run,label,verifySender=false}:{run:(verified:boolean)=>Promise<string>;label:string;verifySender?:boolean}){
 const [busy,set]=useState(false),[text,show]=useState(''),[verified,verify]=useState(false);
 return <div style={{marginBlock:12}}>{verifySender&&<label><input type="checkbox" checked={verified} onChange={e=>{verify(e.target.checked);show('')}}/> I checked the original Outlook sender, intended guest recipient and latest conversation. Prepare a draft only.</label>}<button type="button" disabled={busy||(verifySender&&!verified)} onClick={async()=>{set(true);try{show(await run(verified))}catch{show('Could not prepare a response. Refresh and try again.')}finally{set(false)}}}>{busy?'Checking…':label}</button>
 {text&&<div role="status" style={{whiteSpace:'pre-wrap',padding:16,background:'#f5f4ed',lineHeight:1.55}}>{text}</div>}</div>
}
