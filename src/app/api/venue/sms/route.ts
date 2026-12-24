import {coexistenceRequested} from '@/lib/venue/public-shadow-policy.mjs';
import { normalizePhone, receiveSms, forwardScottAlert, smsCommand, smsCallbackUrl, smsConfigured, smsStatus, validateTwilioSignature } from '@/lib/venue/sms';
import {staffForwardConfig} from '@/lib/venue/sms-forward-policy.mjs';
import { uuidValid } from '@/lib/venue/operations';

export const dynamic='force-dynamic';
export async function POST(request:Request) {
  if(coexistenceRequested()||!smsConfigured() || process.env.HORSEHEAD_SMS_WEBHOOK_ENABLED!=='true')return new Response(null,{status:404});
  if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return new Response(null,{status:415});
  const raw=await request.text();
  if(raw.length>64000)return new Response(null,{status:413});
  const params=new URLSearchParams(raw);
  const url=new URL(request.url), job=url.searchParams.get('job');
  if(job && !uuidValid(job))return new Response(null,{status:400});
  const expected=smsCallbackUrl(job??undefined);
  if(url.search!==new URL(expected).search || !validateTwilioSignature(expected,params,request.headers.get('x-twilio-signature')??'',process.env.HORSEHEAD_TWILIO_AUTH_TOKEN!))
    return new Response(null,{status:403});
  if(params.get('AccountSid')!==process.env.HORSEHEAD_TWILIO_ACCOUNT_SID)return new Response(null,{status:403});
  const sid=params.get('MessageSid')??'';
  if(!/^SM[a-f0-9]{32}$/i.test(sid))return new Response(null,{status:400});
  if(job) {
    await smsStatus(job,sid,params.get('MessageStatus')??'');
    return new Response(null,{status:204});
  }
  const phone=normalizePhone(params.get('From')??'');
  if(!phone || params.get('MessagingServiceSid')!==process.env.HORSEHEAD_TWILIO_MESSAGING_SERVICE_SID)return new Response(null,{status:400});
  const body=params.get('Body')??'',optOutType=params.get('OptOutType')??undefined;
  const staff=staffForwardConfig();
  // Never loop a normal staff reply back to the manager notification number.
  // Provider STOP/START/HELP commands still update the local suppression record.
  if(!staff||phone!==staff.to||smsCommand(body,optOutType)){
   await receiveSms({phone,sid,body,optOutType});
   await forwardScottAlert(sid).catch(()=>{}); // durable inbox still records the reply
  }
  return new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>',{headers:{'content-type':'text/xml'}});
}
