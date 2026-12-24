import {coexistenceRequested} from './public-shadow-policy.mjs';
// Internal staff notifications only. No guest body, number or name is forwarded.
const normalize = phone => {
 const p=String(phone||'').trim().replace(/[\s().-]/g,'');
 return /^\+[1-9]\d{7,14}$/.test(p)?p:/^\d{10}$/.test(p)?'+1'+p:null;
};
export function staffForwardConfig(env=process.env,now=Date.now()){
 if(coexistenceRequested(env)||env.VERCEL_ENV!=='production'||env.HORSEHEAD_SEND_MODE!=='live'||env.HORSEHEAD_SMS_MODE!=='live'||
    env.HORSEHEAD_SMS_FORWARD_MODE!=='live'||env.HORSEHEAD_SMS_FORWARD_VERIFIED!=='true'||env.HORSEHEAD_SMS_FORWARD_CONSENTED!=='true')return null;
 const to=normalize(env.HORSEHEAD_SMS_FORWARD_SCOTT_PHONE),activated=Date.parse(env.HORSEHEAD_SMS_FORWARD_ACTIVATED_AT||'');
 if(!to||!Number.isFinite(activated)||activated>now)return null;
 try{
  const url=new URL(env.HORSEHEAD_SMS_FORWARD_DESK_ORIGIN||'');
  if(url.protocol!=='https:'||url.pathname!=='/'||url.search||url.hash||url.username||url.password||url.port)return null;
  return {to,activatedAt:new Date(activated),body:'Horsehead Lake Lodge: A guest text needs your review. Open the staff desk: '+url.origin+'/operations/sms-handoff'};
 }catch{return null;}
}
