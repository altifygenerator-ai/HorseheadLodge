import {currentStaff} from '@/lib/venue/access';
import {database} from '@/lib/venue/db';
import {notFound} from 'next/navigation';
import {saveRateDraft} from './actions';
import Link from 'next/link';
export const dynamic='force-dynamic';
export const metadata={title:'Owner cabin pricing review',robots:{index:false,follow:false}};
type Draft={id:string;resource_id:string;start_date:string;end_date:string;nightly_cents:number;cleaning_cents:number|null;capacity:number;tax_bps:number|null;owner_verified_at:Date|null;source_reference:string};
export default async function Rates({searchParams}:{searchParams:Promise<{result?:string}>}){
 const actor=await currentStaff();if(!actor||actor.role!=='owner'||actor.email==='bootstrap')notFound();
 const {result}=await searchParams;
 let units:{id:string;name:string;active:boolean}[]=[],drafts:Draft[]=[];
 try{units=await database()<typeof units>`select id,name,active from pms_private.resource where kind='lodging' order by name`;drafts=await database()<Draft[]>`select * from pms_private.native_cabin_draft_list(${actor.email})`;}
 catch{return <main><h1>Owner pricing review</h1><p>Pricing review has not been installed. Direct guest checkout remains disabled.</p><Link href="/operations">Return to desk</Link></main>;}
 return <main style={{maxWidth:850,margin:'2rem auto',padding:'1rem'}}><Link href="/operations">Return to desk</Link><h1>Cabin pricing review</h1>
 <p>Record Scott’s direct-booking pricing and rules. Nothing here publishes rates, enables a cabin, takes a payment or modifies external calendars. Existing restricted cabins stay restricted.</p>
 {result==='recorded'&&<p role="status">Pricing review recorded. Direct booking remains off.</p>}{result==='invalid'&&<p role="alert">Not recorded. Check the required data, or leave verification unchecked until all rules are confirmed.</p>}
 <form action={saveRateDraft} style={{display:'grid',gap:'0.7rem'}}>
 <label>Cabin <select name="unit" required>{units.map(x=><option key={x.id} value={x.id}>{x.name}{x.active?'':' (restricted)'}</option>)}</select></label>
 <label>Start <input required name="start" type="date"/></label><label>End (exclusive) <input required name="end" type="date"/></label>
 <label>Nightly price (USD) <input required name="nightly" type="number" min="0.01" max="10000" step="0.01"/></label>
 <label>Cleaning fee (USD, blank if unknown) <input name="cleaning" type="number" min="0" max="10000" step="0.01"/></label>
 <label>Capacity <input required name="capacity" type="number" min="1" max="30"/></label>
 <label>Tax percent (blank if unknown; explicitly 0 only if verified) <input name="tax" type="number" min="0" max="100" step="0.01"/></label>
 <label>Tax applies to cleaning <select name="tax_cleaning"><option value="">Unknown</option><option value="yes">Yes</option><option value="no">No</option></select></label>
 <label>Minimum nights <input name="min" type="number" min="1" max="30"/></label><label>Maximum nights <input name="max" type="number" min="1" max="30"/></label>
 <label>Cancellation/payment/guest policies <textarea name="policy" maxLength={8000} rows={5}/></label>
 <label>Pet or extra-guest fees, weekly/monthly/seasonal rates, other pricing rules (state none or unknown explicitly) <textarea name="extras" rows={5} maxLength={2000}/></label>
 <label>Source or confirmation reference <input required name="reference" maxLength={200}/></label>
 <label><input type="checkbox" name="verify" value="yes"/> I verified all direct terms with the lodge owner. This marks the review verified; does not activate it.</label>
 <button type="submit">Record pricing review</button>
 </form><h2>Recorded pricing reviews</h2>{drafts.length===0?<p>None recorded.</p>:<ul>{drafts.map(d=><li key={d.id}>{d.resource_id}: {String(d.start_date).slice(0,10)} through {String(d.end_date).slice(0,10)}, nightly ${(d.nightly_cents/100).toFixed(2)}, {d.owner_verified_at?'owner verified':'draft'}, source {d.source_reference}</li>)}</ul>}
 <p>Extra guest rates, pets, length-of-stay discounts and dynamic pricing need further implementation and verified tax treatment before any plan can be enabled.</p>
 </main>;
}
