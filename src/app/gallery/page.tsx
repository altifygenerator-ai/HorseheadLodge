import type {Metadata} from 'next';
import Link from 'next/link';
import {ExperienceGallery} from '@/components/ExperienceGallery';
import {ExperienceCarousel} from '@/components/ExperienceCarousel';
import {featured} from '@/lib/experience';
import {SITE} from '@/lib/content';

export const metadata:Metadata={
 title:'Photo Gallery | Weddings, Lake Views & Lodging in Clarksville, AR',
 description:'Explore real photos of Horsehead Lake Lodge: lakeside ceremonies, celebrations, the reception hall, cabins, the waterfall and the Ozark landscape.',
 alternates:{canonical:'/gallery'},
};
export default function Gallery(){return <>
 <header className="experience-gallery-header"><div className="content-width"><p className="section-label">Around Horsehead Lake Lodge</p><h1>Photo gallery</h1><p>Browse photographs of our ceremony halls, reception spaces, cabins, weddings and lakefront grounds.</p></div></header>
 <div className="gallery-leading"><ExperienceCarousel ids={featured.setting} label="Horsehead Lake and the surrounding property"/></div>
 <section className="content-width gallery-curated-section"><div className="gallery-curated-heading"><p className="section-label">A closer look</p><h2>Wedding photographs</h2><p>Both collections advance automatically. Use the arrows or choose a photograph to look longer.</p></div><div className="gallery-curated-grid"><div><h3>The ceremony</h3><ExperienceCarousel ids={featured.ceremony} label="Horsehead Lake Lodge ceremony photographs" className="gallery-curated-carousel"/></div><div><h3>Wedding moments</h3><ExperienceCarousel ids={featured.weddingMoments} label="Wedding photographs at Horsehead Lake Lodge" className="gallery-curated-carousel"/></div></div></section>
 <section className="content-width experience-gallery-section"><div className="experience-gallery-title"><div><p className="section-label">The photo collection</p><h2>Browse by location</h2></div><p>Browse photographs from the property and real weddings held here. Choose an area to explore, or see everything.</p></div><ExperienceGallery/></section>
 <section className="experience-gallery-closing"><div className="content-width"><h2>Schedule a tour</h2><p>Come walk the ceremony spaces, look out over the water, and talk through what you have in mind.</p><div className="actions"><a className="button button-dark" href={SITE.tour} target="_blank" rel="noopener noreferrer">Schedule a tour</a><Link href="/video-gallery" className="text-link">Watch the films</Link></div></div></section>
 </>}
