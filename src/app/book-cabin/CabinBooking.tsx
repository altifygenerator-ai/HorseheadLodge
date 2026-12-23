'use client';
import {useState} from 'react';
import Turnstile, {type TurnstilePublic} from '@/components/Turnstile';
import type {FormEvent} from 'react';
type Quote={quote:string;name:string;policy:string;dates:{arrival:string;departure:string;guests:number};lodging:number;cleaning:number;tax:number;total:number};
const usd=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
const units=[['main-lodge','Main Lodge'],['waterfall-cabin-1','Waterfall Cabin 1'],['waterfall-cabin-2','Waterfall Cabin 2'],['waterfall-cabin-3','Waterfall Cabin 3'],['glamping-cabin-1','Glamping Cabin 1'],['glamping-cabin-2','Glamping Cabin 2']];
export default function CabinBooking({turnstile}:{turnstile:TurnstilePublic}){
 const [quote,setQuote]=useState<Quote|null>(null),[error,setError]=useState(''),[pending,setPending]=useState(false),[attempt,setAttempt]=useState(0);
 async function submit(e:FormEvent<HTMLFormElement>){
 e.preventDefault();if(pending)return;setPending(true);setError('');const f=new FormData(e.currentTarget);
 try{
  const body=quote?{quote:quote.quote,name:f.get('name'),email:f.get('email'),phone:f.get('phone'),accept:f.get('accept')==='yes'}:
   {unit:f.get('unit'),arrival:f.get('arrival'),departure:f.get('departure'),guests:Number(f.get('guests'))};
  const r=await fetch('/api/native-cabin/'+(quote?'checkout':'quote'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,turnstileToken:f.get('cf-turnstile-response')})});
  const result=await r.json();if(!r.ok)throw Error(result.error??'Could not verify booking');
  if(quote){location.assign(result.url);return;}setQuote(result);
 }catch(e){setError(e instanceof Error?e.message:'Could not verify booking');}finally{setPending(false);setAttempt(v=>v+1);}
 }
 return <section className="content-width venue-tool"><h1>Horsehead cabin checkout test</h1><p role="alert">Isolated sandbox. No real booking or charge. Use test details and a Stripe test card only.</p>
 <form key={quote?'checkout':'quote'} onSubmit={submit} className="venue-form">
 {quote?<><h2>{quote.name}</h2><p>{quote.dates.arrival} to {quote.dates.departure} · {quote.dates.guests} guests</p>
 <dl><dt>Lodging</dt><dd>{usd(quote.lodging)}</dd><dt>Cleaning</dt><dd>{usd(quote.cleaning)}</dd><dt>Tax</dt><dd>{usd(quote.tax)}</dd><dt>Total</dt><dd>{usd(quote.total)}</dd></dl>
 <h3>Approved booking terms</h3><p style={{whiteSpace:'pre-wrap'}}>{quote.policy}</p>
 <label>Name<input name="name" required maxLength={120}/></label><label>Email<input name="email" type="email" required maxLength={240}/></label>
 <label>Phone<input name="phone" type="tel" required maxLength={25}/></label><label><input name="accept" type="checkbox" value="yes" required/> I accept the quoted terms and total.</label></>:
 <><label>Accommodation<select name="unit" required>{units.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
 <label>Arrival<input type="date" name="arrival" required/></label><label>Departure<input type="date" name="departure" required/></label>
 <label>Guests<input type="number" name="guests" min={1} max={30} required defaultValue={2}/></label></>}
 <Turnstile key={(quote?'checkout':'quote')+attempt} settings={turnstile} action={quote?'cabin_checkout':'cabin_quote'}/>
 {error&&<p role="alert">{error}</p>}<button className="button button-dark" disabled={pending}>{pending?'Checking…':quote?'Continue to Stripe test checkout':'Check dates and price'}</button>
 {quote&&<button type="button" disabled={pending} onClick={()=>{setQuote(null);setError('');}}>Change dates</button>}</form></section>
}
