import type {Metadata} from 'next';
import Link from 'next/link';
import {SITE} from '@/lib/content';
import {ExperienceCarousel} from '@/components/ExperienceCarousel';
import {featured} from '@/lib/experience';

export const metadata:Metadata={
 title:'Plan Your Wedding or Event | Dates, Tours & Booking',
 description:'How to inquire about a Horsehead Lake Lodge wedding, private celebration or corporate event. See published package prices, request dates and schedule a venue tour.',
 alternates:{canonical:'/plan-your-event'}
};

export default function PlanYourEvent(){return <>
 <section className="event-plan-intro">
  <div className="content-width event-plan-intro-inner">
   <div><p className="section-label">Planning a celebration</p><h1>Plan your event at Horsehead Lake Lodge</h1>
    <p>Planning a wedding weekend, an intimate celebration at The Enclave or a team retreat? Start with your preferred dates and come see the venue.</p>
    <div className="event-plan-actions"><a className="button button-dark" href={SITE.dates} target="_blank" rel="noopener noreferrer">Browse event dates ↗</a><a className="button button-outline" href={SITE.tour} target="_blank" rel="noopener noreferrer">Schedule a tour ↗</a></div>
   </div>
   <ExperienceCarousel ids={featured.ceremony} label="Real wedding ceremonies and event spaces at Horsehead" className="event-plan-photos"/>
  </div>
 </section>
 <section className="content-width event-plan-steps">
  <div className="event-plan-steps-title"><p className="section-label">How to begin</p><h2>Check dates, packages and tours</h2></div>
  <div className="event-plan-steps-list">
   <article><span className="event-plan-kicker">Event dates</span><h3>Find your date</h3><p>Browse our calendar for open dates and starting prices. An open date is not a reservation or a hold; please get in touch to confirm yours.</p><a href={SITE.dates} target="_blank" rel="noopener noreferrer" className="text-link">Open the event calendar ↗</a></article>
   <article><span className="event-plan-kicker">Find the fit</span><h3>Compare event packages</h3><p>Choose from weekend, weekday and shorter wedding packages. We’ll help you review pricing, accommodations and payment details for your event.</p><Link href="/wedding-packages" className="text-link">See packages &amp; starting rates</Link></article>
   <article><span className="event-plan-kicker">Visit</span><h3>Schedule a tour</h3><p>Come see the ceremony spaces, halls and lake in person. We’ll talk through your guest count and help you find the right space.</p><a href={SITE.tour} target="_blank" rel="noopener noreferrer" className="text-link">Choose a tour time ↗</a></article>
  </div>
 </section>
 <section className="event-plan-questions"><div className="content-width event-plan-questions-inner">
  <div><p className="section-label">Our packages</p><h2>Weddings, events and overnight stays</h2><p>Starting rates are shown below. Contact us for your final quote, available dates and reservation terms.</p></div>
  <div className="event-plan-facts">
   <article><h3>Weekend celebrations</h3><p>{SITE.eventInquiry ? 'Browse open dates to see the price for your wedding weekend.' : 'Our full weekend wedding package starts at $9,900, from Friday at noon to Sunday at 10 a.m.'}</p></article>
   <article><h3>Weekday weddings</h3><p>{SITE.eventInquiry ? 'See the calendar for available weekday packages and dates.' : 'Our weekday wedding package starts at $6,900, from Monday at noon to Thursday at 10 a.m.'}</p></article>
   <article><h3>Smaller gatherings</h3><p>{SITE.eventInquiry ? 'The Enclave is a separate space for smaller gatherings.' : 'The Enclave accommodates up to 50 guests, with event rentals from $800 and a ceremony-space package from $1,900.'}</p></article>
   <article><h3>Cabins and guest rooms</h3><p>Some accommodations are included with wedding packages, and others can be booked separately. Ask us about lodging for your guests.</p></article>
  </div>
 </div></section>
 <section className="content-width event-plan-next"><div><p className="section-label">Ask about your event date</p><h2>Confirm your dates with us</h2><p>For date-hold inquiries, contact <a href={'mailto:'+SITE.eventInquiryEmail}>{SITE.eventInquiryEmail}</a>. We’ll confirm your date and any hold with you directly.</p></div><div className="event-plan-next-links"><a className="button button-dark" href={SITE.eventInquiry ?? ('mailto:'+SITE.eventInquiryEmail+'?subject=Horsehead%20Lake%20Lodge%20event%20date%20inquiry')}>Ask about an event date ↗</a><Link href="/contact" className="text-link">Contact us</Link></div></section>
 </>}