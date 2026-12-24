import {coexistenceRequested} from './public-shadow-policy.mjs';
import {database} from './db';
import {outlookDiscoveryEnabled} from './graph';
import {shadowStart} from './outlook-shadow-state';

export const previewShadowAllowed=()=>outlookDiscoveryEnabled()&&process.env.HORSEHEAD_SMS_MODE==='shadow';
const stateKey='outlook_shadow_start_at';

export async function previewShadowStart(){
  if(!previewShadowAllowed())return undefined;
  const [row]=await database()<{value:string}[]>`select value from venue_state where key=${stateKey}`;
  return shadowStart(row?.value,coexistenceRequested()?undefined:process.env.HORSEHEAD_INBOX_START_AT);
}

/** Owner-triggered. A recent successful scope/folder/calendar probe is required.
 * Starting or restarting begins at database time, never at a caller-provided date.
 */
export async function enableShadowCapture(){
  if(coexistenceRequested()||!previewShadowAllowed())return false;
  const sql=database();
  const [row]=await sql`insert into venue_state(key,value)
    select ${stateKey},to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    where exists(select 1 from venue_integration_health where key='outlook_probe_ready'
      and status='verified_read_only' and checked_at>now()-interval '10 minutes')
    on conflict(key) do update set value=excluded.value where venue_state.value='paused'
    returning key`;
  return Boolean(row)||Boolean(await previewShadowStart());
}

export async function pauseShadowCapture(){
  if(!previewShadowAllowed())return false;
  await database()`insert into venue_state(key,value) values(${stateKey},'paused')
    on conflict(key) do update set value=excluded.value`;
  return true;
}
