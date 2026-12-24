import Link from 'next/link';
import type {Metadata} from 'next';
import {SitePhoto} from '@/components/SitePhoto';
import {ExperienceCarousel} from '@/components/ExperienceCarousel';
import {featured} from '@/lib/experience';
import {SITE} from '@/lib/content';
import {VisitCTA} from '@/components/Shared';
export const metadata:Metadata={title:'Corporate Retreats & Group Events in Clarksville, Arkansas',description:'Explore corporate retreats, meeting space and overnight group events at Horsehead Lake Lodge near the Ozark National Forest.',alternates:{canonical:'/corporate-retreats'}};
const moments=[
 {label:'Meet',heading:'Meeting and dining space',body:'Our 2,500-square-foot event center offers indoor meeting and dining space. Contact us about seating, equipment and your group size.'},
 {label:'Reconnect',heading:'Outdoor team activities',body:'Make room for conversation by the lake, on the courts or around the outdoor gathering areas. Check activity access for your date and group.'},
 {label:'Stay',heading:'Overnight accommodations',body:'The Main Lodge sleeps up to 12 on its current listing, with additional on-site cabins available separately. The venue team can clarify what is included in a retreat package.'},
];
export default function Retreats(){return <>
 <section className="retreat-cover"><div className="content-width retreat-cover-grid"><div><p className="section-label">Corporate retreats &amp; private groups</p><h1>Corporate events and retreats</h1><p>Gather your team by Horsehead Lake for a meeting, company retreat, or celebration with time to step outside.</p><a className="button button-cream" href={SITE.tour} target="_blank" rel="noopener noreferrer">Discuss a retreat ↗</a></div><SitePhoto photo="reception" loading="eager"/></div></section>
 <section className="content-width retreat-moments section-spacing"><div className="retreat-moments-heading"><p className="section-label">Plan the time your way</p><h2>Meetings, team building and lodging</h2></div><div className="retreat-moments-grid">{moments.map(moment=><article key={moment.label}><span className="retreat-moment-label">{moment.label}</span><h3>{moment.heading}</h3><p>{moment.body}</p></article>)}</div></section>
 <section className="retreat-lake-panel"><ExperienceCarousel ids={featured.setting} label="Horsehead Lake and woodland gathering areas" className="retreat-lake-gallery"/><div className="retreat-lake-copy"><p className="section-label">Between sessions</p><h2>Outdoor amenities</h2><p>Our lakefront property has a boat dock, kayaks, canoes, outdoor courts and fire pits. Ask us about recreation for your group and dates.</p><Link href="/amenities" className="text-link">Explore the property</Link></div></section>
 <section className="content-width retreat-rate-section section-spacing"><div className="retreat-rate-intro"><p className="section-label">Published starting prices</p><h2>Corporate packages</h2><p>Venue pricing and accommodation are subject to confirmation with the team. These are published starting amounts, not an automatic reservation or binding quote.</p></div><div className="retreat-rate-list"><div><span>Weekend · Friday noon to Sunday morning</span><strong>From $9,900</strong></div><div><span>Weekday · Monday noon to Thursday morning</span><strong>From $6,900</strong></div><p>The venue also lists shorter corporate options. Ask about custom room setups, sleeping arrangements and the terms for your dates.</p><a className="text-link" href={SITE.dates} target="_blank" rel="noopener noreferrer">See event availability</a></div></section>
 <VisitCTA heading="Plan your corporate retreat" copy="Tell the venue your headcount, dates and meeting needs so they can help you choose a setup."/>
 </>}