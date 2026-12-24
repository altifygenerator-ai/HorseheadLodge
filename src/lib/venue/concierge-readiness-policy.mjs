/** A bounded prelaunch probe. Never runs in previews, live delivery, or normal customer handling. */
export function readinessAllowed(env){
 return env.VERCEL_ENV==='production'&&env.HHL_STAFF_DESK==='true'&&
  env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='false'&&env.NEXT_PUBLIC_SITE_LIVE==='false'&&
  env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false'&&env.HORSEHEAD_SEND_MODE==='shadow'&&env.HORSEHEAD_SMS_MODE==='shadow';
}
/** Claim before provider calls; never retry automatically, even after a timeout. */
export async function runReadinessProbe({env,claim,read,synthetic,record}){
 if(!readinessAllowed(env)||!await claim())return 'disabled_or_already_checked';
 let result='unavailable';
 try{
  let model=env.HORSEHEAD_OPENAI_MODEL?.trim()||'gpt-4.1-mini';
  let status=await read(model);
  if(status!=='authenticated_model_listed')result=status;
  else {
   const classified=await synthetic();
   result=classified?.modelUsed===true?'synthetic_classifier_verified':'synthetic_classifier_review';
  }
 }catch{/* store only a fixed label, never provider data */}
 await record(result);return result;
}
