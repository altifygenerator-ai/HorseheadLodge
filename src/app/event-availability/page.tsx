import {offers,quote,offersEnabled} from '@/lib/venue/offers';
import {SITE} from '@/lib/content';
export const dynamic='force-dynamic';
export const metadata={title:'Wedding dates at Horsehead Lake',robots:{index:false}};
export default async function EventAvailability(){
 const dates=await offers().catch(()=>[]);
 const years=Array.from(new Set(dates.map(d=>String(d.yr))));
 return <section className="content-width venue-tool" style={{paddingBlock:64,maxWidth:940}}>
 <p className="section-label">Horsehead Lake Lodge · Clarksville, Arkansas</p>
 <h1>Wedding dates</h1>
 <p>Tell us when you’d like to celebrate. The lodge will confirm your package, your dates and any cabins you need.</p>
 {years.length?<><p>All times are Central. Sending an inquiry does not reserve a date.</p>
 {years.map(y=><details key={y} open={years[0]===y}><summary style={{padding:18,font:'26px Georgia',cursor:'pointer'}}>{y}</summary>
 {dates.filter(d=>d.yr===y).map(d=><div key={d.id} style={{display:'flex',flexWrap:'wrap',justifyContent:'space-between',gap:12,borderTop:'1px solid #d9d3c7',padding:'18px 0'}}><span>{quote(d)}</span><a href={'/event-inquiry?offer='+encodeURIComponent(d.id)}>Ask about these dates →</a></div>)}</details>)}</>:<p>We’re confirming the calendar. Please contact us before making travel plans.</p>}
 <a className="button button-dark" href={offersEnabled()?'/event-inquiry':'/contact'}>Contact the lodge</a> · <a href={'tel:'+SITE.phone}>{SITE.phoneDisplay}</a></section>
}
