'use client';
import {useState} from 'react';
export default function Concierge({run,label}:{run:()=>Promise<string>;label:string}){
 const [busy,set]=useState(false),[text,show]=useState('');
 return <div style={{marginBlock:12}}><button type="button" disabled={busy} onClick={async()=>{set(true);try{show(await run())}catch{show('Could not prepare a response. Refresh and try again.')}finally{set(false)}}}>{busy?'Checking…':label}</button>
 {text&&<div role="status" style={{whiteSpace:'pre-wrap',padding:16,background:'#f5f4ed',lineHeight:1.55}}>{text}</div>}</div>
}