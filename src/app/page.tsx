import Link from 'next/link';
import type { Metadata } from 'next';
import { SITE } from '@/lib/content';
import { SitePhoto } from '@/components/SitePhoto';
import { PhotoCarousel } from '@/components/PhotoCarousel';
import { ExperienceCarousel } from '@/components/ExperienceCarousel';
import { ExperienceImage } from '@/components/ExperienceImage';
import { featured } from '@/lib/experience';
import { ReviewCarousel } from '@/components/ReviewCarousel';
import { VideoFeature } from '@/components/VideoFeature';
import { TextLink, VisitCTA } from '@/components/Shared';

export const metadata: Metadata = {
  title: 'Horsehead Lake Lodge & Event Center | Clarksville, Arkansas',
  description: 'Weddings, celebrations and lakeside stays at Horsehead Lake Lodge in Clarksville, Arkansas. See the ceremony deck, reception hall, cabins and tour information.',
  alternates: { canonical: '/' },
};

export default function Home() {
  return <>
    <section className="home-hero">
      <div className="hero-photo-wrap"><ExperienceCarousel hero label="Horsehead Lake Lodge property and ceremony spaces" className="hero-slideshow" ids={featured.hero} /></div>
      <div className="hero-text">
        <p className="hero-overline">Horsehead Lake · Clarksville, Arkansas</p>
        <h1>Horsehead Lake Lodge<br /><span>&amp; Event Center</span></h1>
        <p className="hero-copy">Your dream destination for an unforgettable wedding or event.</p>
        <div className="hero-actions"><a href={SITE.tour} target="_blank" rel="noopener noreferrer" className="button button-cream">Book a tour <span aria-hidden="true">↗</span></a><a className="button button-outline hero-secondary" href={SITE.dates} target="_blank" rel="noopener noreferrer">Available dates</a></div>
      </div>
      <div className="hero-location-note"><span className="hero-location-rule"/>Weddings · Celebrations · Lakeside stays</div>
    </section>

    <nav className="home-quick-nav" aria-label="Plan your visit">
      <Link href="/weddings"><strong>Weddings</strong><span>See the ceremony and reception spaces</span></Link>
      <Link href="/cabins"><strong>Cabins</strong><span>Find a place to stay by the lake</span></Link>
      <Link href="/the-enclave"><strong>The Enclave</strong><span>Explore smaller gatherings</span></Link>
      <Link href="/things-to-do"><strong>Explore the area</strong><span>Wineries, trails and good places to eat</span></Link>
    </nav>

    <section className="narrow-intro section-spacing">
      <p className="section-label">Welcome to Horsehead Lake Lodge</p>
      <h2>Welcome to Horsehead Lake Lodge &amp; Event Center.</h2>
      <p>Arkansas’s premier wedding and event venue, surrounded by the breathtaking beauty of the Ozark National Forest. Our property includes indoor and outdoor ceremony spaces, a reception hall, overnight accommodations and The Enclave for smaller events.</p>
      <TextLink href="/weddings">See the wedding venue</TextLink>
    </section>

    <section className="feature-block content-width section-spacing feature-first">
      <ExperienceImage id="img-7181" className="feature-photo" sizes="(max-width: 900px) 100vw, 50vw" />
      <div className="feature-copy">
        <p className="section-label">Weddings at Horsehead</p>
        <h2>Escape &amp; Celebrate Your Wedding</h2>
        <p>Our 72-acre property offers a picturesque setting for ceremonies, with stunning views that will create cherished memories. The ceremony deck, indoor ceremony hall, reception hall, bridal suite and rooftop sky deck are all on the property, with weekend and weekday wedding packages available.</p>
        <div className="actions"><TextLink href="/weddings">Explore weddings</TextLink><TextLink href="/wedding-packages">Wedding packages</TextLink></div>
      </div>
    </section>

    <section className="venue-gallery section-spacing">
      <div className="content-width"><div className="section-heading-row"><div><p className="section-label">The ceremony spaces</p><h2>Ceremony and reception spaces</h2><p>Browse photographs of the ceremony deck, halls and grounds.</p></div><TextLink href="/gallery">View all photographs</TextLink></div>
        <div className="venue-gallery-grid venue-space-links">
          <Link href="/weddings#reception"><SitePhoto photo="reception"/><span>Reception Hall</span></Link>
          <Link href="/weddings#ceremony"><ExperienceImage id="img-6091" sizes="(max-width:700px) 50vw,25vw"/><span>Ceremony Deck</span></Link>
          <Link href="/gallery"><ExperienceImage id="img-4631-1" sizes="(max-width:700px) 50vw,25vw"/><span>Connecting Walkway</span></Link>
          <Link href="/weddings#ceremony"><SitePhoto photo="ceremony"/><span>Ceremony Hall</span></Link>
        </div>
        <ExperienceCarousel label="Real weddings at Horsehead Lake Lodge" className="venue-showcase" ids={[...featured.weddingMoments,...featured.ceremony.slice(0,2)]} />
      </div>
    </section>

    <section className="horsehead-experience-story"><div className="horsehead-experience-story-photo"><ExperienceImage id="img-8775" sizes="(max-width: 900px) 100vw, 55vw" /></div><div className="horsehead-experience-story-copy"><p className="section-label">Beyond the celebration</p><h2>A Quintessential Outdoor Experience</h2><p>Embrace the tranquility of Horsehead Lake, with time to explore the water at your own pace. Spend time at the boat dock, take a kayak or canoe out on the lake, or gather around a fire pit after the celebration.</p><p>The waterfall cabins sit near the spillway on Horsehead Creek, and our glamping cabins are tucked into the woods near the water.</p><TextLink href="/gallery">Explore the property photographs</TextLink></div></section>

    <section className="stays-section section-spacing"><div className="content-width">
      <div className="section-heading-row"><div><p className="section-label">Stay at Horsehead</p><h2>Lodge and cabin rentals</h2><p>Choose the Main Lodge, one of three Waterfall Cabins or one of two Glamping Cabins.</p></div><TextLink href="/cabins">View accommodations</TextLink></div>
      <div className="home-stay-grid">
        <Link className="home-stay-large" href="/cabins/main-lodge"><SitePhoto photo="lodge" /><div className="home-stay-caption"><h3>The Main Lodge</h3><span>See the lodge →</span></div></Link>
        <div className="home-stay-side"><Link href="/cabins/waterfall-cabins"><SitePhoto photo="waterfall" /><div><h3>Waterfall Cabins</h3><span>View cabins →</span></div></Link><Link href="/cabins/glamping-cabins"><SitePhoto photo="glamping" /><div><h3>Glamping Cabins</h3><span>View cabins →</span></div></Link></div>
      </div></div></section>

    <section className="enclave-feature"><div className="content-width enclave-inner"><PhotoCarousel className="enclave-photo" label="Photographs of The Enclave" slides={[{photo:"enclave",caption:"Event table at The Enclave"},{photo:"enclaveRoom",caption:"Ceremony setup at The Enclave"},{photo:"enclaveView",caption:"Lake view from The Enclave"},{photo:"enclaveSetting",caption:"Covered deck at The Enclave"},{photo:"enclaveDetails",caption:"The Enclave exterior"}]} /><div><p className="section-label light-label">The Enclave</p><h2>An Intimate Setting Above the Water</h2><p>The Enclave overlooks the lake and is available for intimate weddings, showers, birthdays and other gatherings of up to 50 guests.</p><TextLink href="/the-enclave">Explore The Enclave</TextLink></div></div></section>

    <section className="home-film section-spacing"><div className="content-width home-film-grid"><div className="home-film-copy"><p className="section-label">A look at a real wedding</p><h2>Wedding films</h2><p>Watch a wedding filmed here and see the ceremony and reception spaces in use.</p><TextLink href="/video-gallery">More video and venue views</TextLink></div><VideoFeature videoId="dcqyySknUgg" title="A wedding at Horsehead Lake Lodge" credit="Film by Wild Bloom Films" /></div></section>

    <section className="home-nearby section-spacing"><div className="content-width home-nearby-inner"><div className="home-nearby-copy"><p className="section-label">Make a weekend of it</p><h2>Explore Clarksville and the Ozarks</h2><p>Visit the nearby hiking trails, restaurants in Clarksville and wineries around Altus during your stay.</p><div className="home-nearby-links"><Link href="/things-to-do/wineries">Wineries in the River Valley <span aria-hidden="true">↗</span></Link><Link href="/things-to-do/restaurants">Restaurants &amp; dining <span aria-hidden="true">↗</span></Link><Link href="/things-to-do/trails">Hiking &amp; waterfalls <span aria-hidden="true">↗</span></Link></div></div><ExperienceCarousel ids={featured.setting} className="home-nearby-carousel" label="Horsehead Lake and the surrounding Ozarks" /></div></section>

    <section className="review-section section-spacing"><div className="content-width"><p className="section-label">What Our Guests Are Saying</p><ReviewCarousel /><p className="venue-award-link"><a href="https://www.zola.com/wedding-vendors/wedding-venues/horsehead-lake-lodge-and-event-center?utm_source=vendor&utm_medium=various&utm_content=award" target="_blank" rel="noopener noreferrer">Best of Zola 2025 ↗</a></p></div></section>
    <section className="content-width home-inquiry-section"><div><p className="section-label">Get in touch</p><h2>Ask about your wedding or event</h2><p>Tell us about your preferred dates and guest count. Contact us at <a href={'tel:'+SITE.phone}>{SITE.phoneDisplay}</a> or <a href={'mailto:'+SITE.email}>{SITE.email}</a>.</p></div><Link className="button button-dark" href={SITE.eventInquiry??'/contact'}>Send an inquiry</Link></section>
    <VisitCTA />
  </>;
}
