import Link from 'next/link';
import type {Metadata} from 'next';
import {SitePhoto} from '@/components/SitePhoto';
import {ExperienceCarousel} from '@/components/ExperienceCarousel';
import {featured} from '@/lib/experience';
import {SITE} from '@/lib/content';
import {VisitCTA} from '@/components/Shared';
export const metadata:Metadata={title:'Corporate Retreats & Group Events in Clarksville, Arkansas',description:'Explore corporate retreats, meeting space and overnight group events at Horsehead Lake Lodge near the Ozark National Forest.',alternates:{canonical:'/corporate-retreats'}};
const moments=[
 {label:'Meet',heading:'Refocus Your Vision',body:'Escape the noise and make time for your team. Our 2,500-square-foot event center offers space for meetings and group dining. Ask us about seating and equipment.'},
 {label:'Reconnect',heading:'Strengthen Your Team',body:'Step outside between meetings. Spend time together by the lake, on the courts or around the fire pits.'},
 {label:'Stay',heading:'Recharge and Reenergize',body:'Wake up to lakefront views at the Main Lodge, which sleeps up to 12. Additional cabins are available separately; ask us about lodging for your group.'},
];
export default function Retreats(){return <>
 <section className="retreat-cover"><div className="content-width retreat-cover-grid"><div><p className="section-label">Corporate retreats &amp; private groups</p><h1>Corporate Events &amp; Retreats</h1><p>Bring your team to Horsehead Lake Lodge for meetings, team building and time away from the office, surrounded by the Ozark National Forest.</p><a className="button button-cream" href={SITE.tour} target="_blank" rel="noopener noreferrer">Book a tour ↗</a></div><SitePhoto photo="reception" loading="eager"/></div></section>
 <section className="content-width retreat-moments section-spacing"><div className="retreat-moments-heading"><p className="section-label">Plan the time your way</p><h2>Meetings, team building and lodging</h2></div><div className="retreat-moments-grid">{moments.map(moment=><article key={moment.label}><span className="retreat-moment-label">{moment.label}</span><h3>{moment.heading}</h3><p>{moment.body}</p></article>)}</div></section>
 <section className="retreat-lake-panel"><ExperienceCarousel ids={featured.setting} label="Horsehead Lake and woodland gathering areas" className="retreat-lake-gallery"/><div className="retreat-lake-copy"><p className="section-label">Between sessions</p><h2>Outdoor amenities</h2><p>Our lakefront property has a boat dock, kayaks, canoes, outdoor courts and fire pits. Ask us about recreation for your group and dates.</p><Link href="/amenities" className="text-link">Explore the property</Link></div></section>
 <section className="content-width retreat-rate-section section-spacing"><div className="retreat-rate-intro"><p className="section-label">Our packages</p><h2>Corporate packages</h2><p>Choose a weekend or weekday retreat. Get in touch for current rates, availability and lodging options for your group.</p></div><div className="retreat-rate-list"><div><span>Weekend · Friday noon to Sunday morning</span><strong>From $9,900</strong></div><div><span>Weekday · Monday noon to Thursday morning</span><strong>From $6,900</strong></div><p>Shorter corporate packages are also available. Tell us about your group size, dates and meeting needs.</p><a className="text-link" href={SITE.dates} target="_blank" rel="noopener noreferrer">See event availability</a></div></section>
 <VisitCTA heading="Plan your corporate retreat" copy="Tell us about your group, preferred dates and meeting plans. We’d love to show you the property."/>
 </>}