import {CeremonyPanorama} from '@/components/CeremonyPanorama';
import Link from 'next/link';
import type {Metadata} from 'next';
import {SITE} from '@/lib/content';
import {SitePhoto} from '@/components/SitePhoto';
import {ExperienceCarousel} from '@/components/ExperienceCarousel';
import {ExperienceImage} from '@/components/ExperienceImage';
import {featured} from '@/lib/experience';
import {VisitCTA} from '@/components/Shared';
export const metadata:Metadata={title:'Lakeside Wedding Venue in Clarksville, Arkansas',description:'Host a weekend wedding at Horsehead Lake Lodge with a lake-facing ceremony deck, event halls and guest accommodations near the Ozark National Forest.',alternates:{canonical:'/weddings'}};
export default function Weddings(){return <>
<section className="weddings-cover">
 <ExperienceCarousel hero ids={['dsc00537copy-1',...featured.ceremony]} label="Real wedding ceremonies at Horsehead Lake Lodge" className="weddings-cover-media"/>
 <div className="weddings-cover-shade"/>
 <div className="content-width weddings-cover-content"><p className="section-label">Weddings at Horsehead Lake Lodge</p><h1>A lakeside wedding venue in Arkansas</h1><p>Celebrate your wedding overlooking Horsehead Lake with the Ozark National Forest as your backdrop. Indoor and outdoor ceremony spaces, a reception hall and overnight lodging are all on the property.</p><div className="actions"><a href={SITE.tour} target="_blank" rel="noopener noreferrer" className="button button-cream">Schedule a tour ↗</a><Link href="/wedding-packages" className="weddings-cover-link">Wedding packages <span aria-hidden="true">→</span></Link></div></div>
 <p className="weddings-cover-footnote">Horsehead Lake · Clarksville, Arkansas</p>
</section>
<section className="content-width wedding-editorial-opening"><div><p className="section-label">The setting</p><h2>Our wedding venue</h2></div><p>Our 72-acre lakefront property has a ceremony deck, indoor ceremony hall, reception hall and overnight accommodations for wedding weekends.</p></section>
<section className="wedding-scene wedding-scene-ceremony" id="ceremony"><div className="wedding-scene-photo"><ExperienceImage id="img-6897" sizes="(max-width:900px) 100vw,60vw"/></div><div className="wedding-scene-copy"><p className="section-label">The ceremony</p><h2>Ceremony deck and ceremony hall</h2><p>Exchange vows on the deck above Horsehead Lake or inside our ceremony hall, which accommodates up to 200 guests. Ask us about the layout for your ceremony.</p><Link href="/gallery" className="text-link">See ceremony photographs</Link></div></section>
<section className="wedding-scene wedding-scene-reception" id="reception"><div className="wedding-scene-copy"><p className="section-label">The reception</p><h2>Reception hall</h2><p>The reception hall has timber finishes, room for your guests to dine together and views toward the lake. Come see the hall when you tour the property.</p><Link href="/gallery" className="text-link">Browse the reception gallery</Link></div><div className="wedding-scene-photo"><ExperienceCarousel ids={featured.reception} label="Reception hall and real celebrations at Horsehead Lake Lodge" className="wedding-scene-gallery"/></div></section>
<CeremonyPanorama/>
<section className="wedding-gallery-interlude"><div className="content-width wedding-gallery-interlude-heading"><p className="section-label">Real weddings at Horsehead</p><h2>Wedding gallery</h2><p>See how couples have used the ceremony and reception spaces for their weddings.</p></div><ExperienceCarousel ids={featured.weddingMoments} label="Real wedding moments at Horsehead Lake Lodge" className="wedding-gallery-interlude-carousel"/></section>
<section className="content-width wedding-weekend section-spacing"><div className="wedding-weekend-copy"><p className="section-label">The whole weekend</p><h2>Weekend wedding packages</h2><p>Our full weekend package includes the ceremony deck and halls, bridal suite, rooftop sky deck and lodging for up to 26 guests. Ask us about additional cabins and room arrangements.</p><div className="wedding-weekend-links"><Link href="/wedding-packages" className="text-link">Packages &amp; starting prices</Link><Link href="/cabins" className="text-link">Explore the lodging</Link></div></div><div className="wedding-weekend-pictures"><SitePhoto photo="bridal"/><SitePhoto photo="lodge"/></div></section>
<section className="wedding-small-events"><div className="content-width wedding-small-events-inner"><div><p className="section-label">A smaller gathering?</p><h2>The Enclave</h2><p>Another setting on the property for intimate weddings and private events with up to 50 guests.</p><Link href="/the-enclave" className="text-link">Explore The Enclave</Link></div><SitePhoto photo="enclave"/></div></section>
<VisitCTA heading="Schedule a wedding tour" copy="Walk through the halls and ceremony deck, look at the accommodations and discuss your wedding plans with us."/>
</>}