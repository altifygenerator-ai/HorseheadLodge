import {database} from './db';
import {entryEnabled,uuidValid} from './operations';
export const offersEnabled=()=>entryEnabled()&&process.env.HORSEHEAD_VERIFIED_EVENT_DATES==='true';
export async function offers(id=''){
 if(!offersEnabled()||(id&&!uuidValid(id)))return [];
 return database()<{id:string;yr:string;beginning:string;finish:string;cents:number}[]>`select id,to_char(starts_at at time zone 'America/Chicago','YYYY') yr,to_char(starts_at at time zone 'America/Chicago','Dy, Mon DD YYYY HH12:MI AM') as beginning,to_char(ends_at at time zone 'America/Chicago','Dy, Mon DD YYYY HH12:MI AM') as finish,price_cents::int as cents from pms_private.requestable_events where (${id}='' or id::text=${id}) order by starts_at`;
}
export function quote(o:{beginning:string;finish:string;cents:number}){return o.beginning+' – '+o.finish+' CT · '+(o.cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'})}
