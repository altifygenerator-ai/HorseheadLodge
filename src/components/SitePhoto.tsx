import Image from 'next/image';
import {PHOTOS, type PhotoKey} from '@/lib/content';

type Props={photo:PhotoKey;className?:string;loading?:'eager'|'lazy';sizes?:string};
export function SitePhoto({photo,className='',loading='lazy',sizes='(max-width: 900px) 100vw, 66vw'}:Props){
  const item=PHOTOS[photo];
  return <div className={`site-photo ${className}`}><Image src={'/photos/'+item.file} alt={item.alt} width={1600} height={1080} loading={loading} sizes={sizes} quality={90}/></div>;
}
