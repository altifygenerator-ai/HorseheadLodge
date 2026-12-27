import Link from 'next/link';
import type {Metadata} from 'next';
import {ExperienceImage} from '@/components/ExperienceImage';
import {ExperienceCarousel} from '@/components/ExperienceCarousel';
import {featured} from '@/lib/experience';
export const metadata:Metadata={title:'Hiking, Waterfalls & Ozark Outings Near Horsehead Lake',description:'Explore Horsehead Creek spillway and regional hikes including Pam’s Grotto, Hawksbill Crag, Glory Hole Falls and Spy Rock. Check trail conditions before travel.',alternates:{canonical:'/things-to-do/trails'}};
const regional=[
 {name:'Pam’s Grotto',description:'A waterfall and rock shelter in the Ozarks, well worth a day out when conditions allow.',type:'Waterfall outing'},
 {name:'Hawksbill Crag / Whitaker Point',description:'Also known as Whitaker Point, this famous bluff offers sweeping views of the Upper Buffalo area. Allow time for a day trip.',type:'Bluff overlook'},
 {name:'Glory Hole Falls',description:'A beautiful waterfall near Ozone that flows through an opening in the rock. Conditions change with the weather.',type:'Waterfall outing'},
 {name:'Spy Rock',description:'A longer hike for guests looking to spend a day exploring the Ozarks.',type:'Longer regional hike'},
];
export default function Trails(){return <>
<section className="trail-cover"><ExperienceImage id="img-5705" sizes="100vw"/><div className="trail-cover-shade"/><div className="content-width trail-cover-content"><p className="section-label">Outside at Horsehead</p><h1>Hiking and waterfalls near Horsehead Lake</h1><p>Explore Horsehead Creek near the lodge, or take a day trip to waterfalls and overlooks throughout the Ozarks.</p></div></section>
<section className="content-width trail-local section-spacing"><div className="trail-local-side"><p className="section-label">On the property</p><h2>Horsehead Creek spillway</h2><p>The falls beside our Waterfall Cabins are especially beautiful after a good rain. The flow varies with the weather and may be low in dry periods.</p><p>Ask the lodge about access and stay clear of slick rock and high water.</p><Link href="/cabins/waterfall-cabins" className="text-link">See the Waterfall Cabins</Link></div><ExperienceCarousel ids={featured.setting} label="Horsehead Lake and wooded grounds" className="trail-local-gallery"/></section>
<section className="trail-field-guide"><div className="content-width"><div className="trail-field-head"><p className="section-label">Beyond Horsehead Lake</p><h2>Hiking and waterfall day trips</h2><p>Head out for a day trip to one of these Ozark hikes. These trails are off the property, so check the route and conditions before you leave.</p></div><div className="trail-field-grid">{regional.map(place=><article key={place.name}><p className="trail-field-kind">{place.type}</p><h3>{place.name}</h3><p>{place.description}</p></article>)}</div><div className="trail-field-warning"><strong>Before you go</strong><p>Forest roads, trail access and cell service vary. Check current trail guidance, wear suitable footwear and leave enough daylight for the return.</p></div></div></section>
<section className="content-width trail-return"><h2>Stay at Horsehead Lake Lodge</h2><div><p>A cabin, the dock and a quiet sunset make a good end to a day outdoors.</p><Link href="/cabins" className="text-link">Find your stay</Link></div></section>
</>}