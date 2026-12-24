import type {Metadata} from 'next';
import Link from 'next/link';
import {ExperienceGallery} from '@/components/ExperienceGallery';
import {SITE} from '@/lib/content';

export const metadata:Metadata={
 title:'Photo Gallery | Weddings, Lake Views & Lodging in Clarksville, AR',
 description:'Explore real photos of Horsehead Lake Lodge: lakeside ceremonies, celebrations, the reception hall, cabins, the waterfall and the Ozark landscape.',
 alternates:{canonical:'/gallery'},
};
export default function Gallery(){return <>
 <header className="experience-gallery-header"><div className="content-width"><h1>Photo Gallery</h1></div></header>
 <section className="content-width experience-gallery-section photo-first-gallery"><ExperienceGallery/></section>
 <section className="experience-gallery-closing"><div className="content-width"><h2>Schedule a tour</h2><p>Come walk the ceremony spaces, look out over the water, and talk through what you have in mind.</p><div className="actions"><a className="button button-dark" href={SITE.tour} target="_blank" rel="noopener noreferrer">Schedule a tour</a><Link href="/video-gallery" className="text-link">Watch the films</Link></div></div></section>
 </>}
