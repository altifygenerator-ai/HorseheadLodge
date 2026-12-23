'use client';
import {useEffect,useState} from 'react';
type Result={state:string;unit:string;arrival:string;departure:string;total:number;guests:number};
export default function Receipt(){
 const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(false);
 async function check(){setError(false);try{const r=await fetch('/api/native-cabin/receipt',{method:'POST'});if(!r.ok)throw Error();setResult(await r.json());}catch{setError(true);}}
 useEffect(()=>{void check();},[]);
 return <section className="content-width venue-tool"><h1>Sandbox booking receipt</h1><p>No real reservation or charge.</p>
 {error?<p role="alert">Unable to verify this checkout. Do not pay again.</p>:result?<><p>{result.unit} · {result.arrival} to {result.departure} · {result.guests} guests</p>
 <p>Test total: {new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(result.total/100)}</p>
 <p role="status">{result.state==='confirmed'?'Test booking and payment verified.':result.state==='review'?'Staff review required. Do not pay again.':result.state==='expired'?'Checkout expired. No booking confirmed.':'Payment is not yet verified.'}</p></>:<p>Checking provider and inventory…</p>}
 <button className="button button-dark" onClick={check}>Check payment status</button></section>
}
