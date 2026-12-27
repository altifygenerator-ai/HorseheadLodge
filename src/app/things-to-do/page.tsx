import Link from 'next/link';
import type {Metadata} from 'next';
import {ExperienceCarousel} from '@/components/ExperienceCarousel';
import {ExperienceImage} from '@/components/ExperienceImage';
import {featured} from '@/lib/experience';
import {PageIntro} from '@/components/Shared';
export const metadata:Metadata={title:'Things to Do Around Horsehead Lake Lodge',description:'Discover the lake, waterfall, Ozark hikes, local restaurants and the wineries of Altus and Wiederkehr Village.',alternates:{canonical:'/things-to-do'}};
const guides=[
 {title:'Arkansas wine country',description:'Visit wineries around Altus and Wiederkehr Village.',href:'/things-to-do/wineries',link:'Explore the wineries'},
 {title:'Restaurants along the way',description:'Find local restaurants in Clarksville, Oark and Altus.',href:'/things-to-do/restaurants',link:'Where to eat'},
 {title:'Hiking & waterfalls',description:'Explore Horsehead Creek and hiking destinations around the Ozarks.',href:'/things-to-do/trails',link:'Explore the trails'},
];
export default function ThingsToDo(){return <>
 <PageIntro label="Explore the area" title="Things to Do Near Horsehead Lake Lodge" lead="Enjoy time by the lake, or head out to explore the restaurants, wineries and hiking trails of the Arkansas River Valley and Ozarks." photo="lake"/>
 <section className="content-width section-spacing guide-editorial"><div className="guide-editorial-copy"><p className="section-label">Start here</p><h2>Horsehead Lake and Creek</h2><p>Take a kayak or canoe out, walk down to the water, or spend a slow morning on the dock. The creek spillway is close to the Waterfall Cabins, although its flow depends on rainfall.</p><p>Ask us about lake access and conditions during your stay.</p><Link href="/amenities" className="text-link">On-site amenities</Link></div><ExperienceCarousel ids={featured.setting} label="Scenery around Horsehead Lake Lodge" className="guide-editorial-carousel"/></section>
 <section className="excursion-guide-panel"><div className="content-width"><div className="guide-heading"><p className="section-label">Beyond the property</p><h2>Explore the area</h2></div><div className="excursion-guide-grid">{guides.map(item=><article key={item.href}><h3>{item.title}</h3><p>{item.description}</p><Link href={item.href} className="text-link">{item.link}</Link></article>)}</div></div></section>
 <section className="content-width section-spacing excursion-picture-feature"><ExperienceImage id="img-8775" sizes="(max-width:900px) 100vw,55vw"/><div><p className="section-label">Stay a little longer</p><h2>Stay at Horsehead Lake Lodge</h2><p>Stay by the waterfall, tuck away beneath the trees or bring your group to the Main Lodge.</p><Link className="text-link" href="/cabins">Explore the accommodations</Link></div></section>
 </>}