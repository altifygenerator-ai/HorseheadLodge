'use client';
import {useEffect,useRef,useState} from 'react';
import Script from 'next/script';

export type TurnstilePublic={mode:'off'|'test'|'live'|'invalid';siteKey?:string};
type WidgetApi={render:(el:HTMLElement,options:Record<string,unknown>)=>string;remove:(id:string)=>void};
declare global{interface Window{turnstile?:WidgetApi}}
export default function Turnstile({settings,action}:{settings:TurnstilePublic;action:'event_inquiry'|'tour_booking'|'cabin_quote'|'cabin_checkout'}){
 const host=useRef<HTMLDivElement|null>(null),[ready,setReady]=useState(false),[error,setError]=useState(false),[token,setToken]=useState('');
 useEffect(()=>{
  if(!ready||!host.current||!settings.siteKey||!window.turnstile)return;
  let active=true;const api=window.turnstile;let id:string|undefined;
  try{id=api.render(host.current,{sitekey:settings.siteKey,action,'response-field':false,callback:(t:string)=>{if(active){setToken(t);setError(false);}},
 'expired-callback':()=>{if(active){setToken('');setError(true);}},'timeout-callback':()=>{if(active){setToken('');setError(true);}},'error-callback':()=>{if(active){setToken('');setError(true);}return true;}});}
  catch{setError(true);}
  return ()=>{active=false;if(id!==undefined){try{api.remove(id);}catch{}}};
 },[ready,settings.siteKey,action]);
 if(settings.mode==='off')return null;
 if(settings.mode==='invalid'||!settings.siteKey)return <p role="alert">Security verification is unavailable. Please try again later or contact the lodge.</p>;
 return <div><Script id="horsehead-turnstile" src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={()=>setReady(true)} onError={()=>{setError(true);setToken('');}}/>
 <div ref={host}/><input type="hidden" name="cf-turnstile-response" value={token}/>
 {error&&<p role="alert">Security verification was interrupted. Refresh the page or try again.</p>}
 </div>;
}
