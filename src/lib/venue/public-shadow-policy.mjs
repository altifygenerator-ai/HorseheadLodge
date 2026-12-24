// Explicit launch staging mode: public intake, existing staff desk and pinned
// inbound sources may coexist, but no outbound jobs or new provider connections.
/** @param {Record<string,string|undefined>} env */
export const coexistenceRequested=(env=process.env)=>env.HHL_PUBLIC_SHADOW_COEXISTENCE==='true';
/** @param {Record<string,string|undefined>} env */
export const isolatedFlags=(env=process.env)=>env.NEXT_PUBLIC_SITE_LIVE==='false'&&env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false';
/** @param {Record<string,string|undefined>} env */
export const coexistenceAllowed=(env=process.env)=>coexistenceRequested(env)&&
 env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.HHL_STAFF_DESK==='true'&&
 env.HORSEHEAD_SEND_MODE==='shadow'&&env.HORSEHEAD_SMS_MODE==='shadow'&&env.HORSEHEAD_ALLOW_BOOTSTRAP_ACCESS==='false'&&
 !!env.DATABASE_URL&&(env.HORSEHEAD_STAFF_SECRET?.length||0)>=32&&
 ['true','false'].includes(env.NEXT_PUBLIC_SITE_LIVE)&&['true','false'].includes(env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE)&&
 (env.NEXT_PUBLIC_HORSEHEAD_AUTOMATION_LIVE==='false'||env.NEXT_PUBLIC_SITE_LIVE==='true');
/** @param {Record<string,string|undefined>} env */
export const isolatedProductionDesk=(env=process.env)=>!coexistenceRequested(env)&&env.VERCEL_ENV==='production'&&
 env.HHL_STAFF_DESK==='true'&&env.HORSEHEAD_SEND_MODE==='shadow'&&isolatedFlags(env)&&
 !!env.DATABASE_URL&&(env.HORSEHEAD_STAFF_SECRET?.length||0)>=32;
/** @param {Record<string,string|undefined>} env */
export const productionDeskAllowed=(env=process.env)=>isolatedProductionDesk(env)||coexistenceAllowed(env);
/** @param {Record<string,string|undefined>} env */
export const smsConsentAllowed=(env=process.env)=>!coexistenceRequested(env)&&env.HORSEHEAD_SMS_CONSENT_FORM_ENABLED==='true';
