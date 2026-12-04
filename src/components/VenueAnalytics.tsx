'use client';
import {useEffect,useState,useRef} from 'react';
import {usePathname,useSearchParams} from 'next/navigation';

type GaWindow=Window&{dataLayer?:unknown[];gtag?:(...args:unknown[])=>void;[key:string]:unknown};
const measurement=process.env.NEXT_PUBLIC_HORSEHEAD_GA4_MEASUREMENT_ID??'';
const configured=process.env.NEXT_PUBLIC_SITE_LIVE==='true'&&process.env.NEXT_PUBLIC_HORSEHEAD_GA4_ENABLED==='true'&&/^G-[A-Z0-9]{6,20}$/.test(measurement);
const consentKey='horsehead-analytics-consent';
export function VenueAnalytics(){
  const path=usePathname();
  const query=useSearchParams();
  const lastPage=useRef('');
  const [consent,setConsent]=useState<'unknown'|'yes'|'no'>('unknown');
  const eligible=configured&&!/^\/(?:operations|api)(?:\/|$)/.test(path);
  useEffect(()=>{
    if(!configured)return;
    try {const value=localStorage.getItem(consentKey);if(value==='yes'||value==='no')setConsent(value);}catch{/* no stored consent */}
  },[]);
  useEffect(()=>{
    if(!configured)return;
    const w=window as unknown as GaWindow;
    w['ga-disable-'+measurement]=!eligible||consent!=='yes';
    if(!eligible||consent!=='yes')return;
    w.dataLayer??=[];
    if(!w.gtag)w.gtag=function(){w.dataLayer!.push(arguments);};
    if(!document.getElementById('horsehead-ga4')){
      const script=document.createElement('script');
      script.id='horsehead-ga4';script.async=true;
      script.referrerPolicy='no-referrer';
      script.src='https://www.googletagmanager.com/gtag/js?id='+measurement;
      w.gtag('js',new Date());
      w.gtag('config',measurement,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+path});
      document.head.appendChild(script);
    }
    const safeLocation=location.origin+path;
    if(lastPage.current!==path){w.gtag('event','page_view',{page_location:safeLocation,page_title:document.title});lastPage.current=path;}
    const node=document.querySelector<HTMLElement>('[data-venue-conversion][data-venue-receipt]');
    const event=node?.dataset.venueConversion;
    const receipt=node?.dataset.venueReceipt;
    if(receipt&&['lead_form_submit','tour_booked'].includes(event??'')){
      try {
        const key='horsehead-conversion:'+receipt;
        if(!sessionStorage.getItem(key)){
          sessionStorage.setItem(key,'1');
          w.gtag('event',event,{page_location:safeLocation});
        }
      }catch{/* do not send repeat-prone conversion without storage */}
    }
  },[path,query,eligible,consent]);
  if(!eligible)return null;
  function choose(value:'yes'|'no'){
    try{localStorage.setItem(consentKey,value);}catch{/* session-only choice */}
    setConsent(value);
  }
  return <div className="content-width venue-inline" aria-label="Analytics preferences">
    {consent==='unknown'?<><span>Allow website usage analytics?</span><button type="button" onClick={()=>choose('yes')}>Allow</button><button type="button" onClick={()=>choose('no')}>Decline</button></>:<button type="button" onClick={()=>choose(consent==='yes'?'no':'yes')}>{consent==='yes'?'Disable website analytics':'Enable website analytics'}</button>}
  </div>;
}
