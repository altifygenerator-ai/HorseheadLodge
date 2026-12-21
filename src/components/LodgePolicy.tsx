import Link from 'next/link';
import {SITE} from '@/lib/content';
export default function LodgePolicy({title,intro,sections}:{title:string;intro:string;sections:string[][]}){
return <article style={{maxWidth:790,margin:'auto',padding:'clamp(8rem,15vw,12rem) 6% 5rem',lineHeight:1.7,overflowWrap:'anywhere',boxSizing:'content-box'}}>
<p style={{fontSize:14,letterSpacing:1}}>HORSEHEAD LAKE LODGE PMS · December 20, 2026</p>
<h1 style={{fontSize:'clamp(2.25rem,5vw,3.75rem)',lineHeight:1.08,marginBlock:24}}>{title}</h1>
<p style={{fontSize:'1.15rem'}}>{intro}</p>
{[...sections,['Contact Horsehead Lake Lodge','Questions or requests can be sent to the lodge at '+SITE.address+'.']].map(([heading,body])=><section key={heading} style={{borderTop:'1px solid #877b6738',marginTop:30,paddingTop:20}}><h2 style={{fontSize:'1.6rem',margin:'0 0 8px'}}>{heading}</h2><p>{body}</p></section>)}
<p><a href="mailto:contact@horseheadlakelodge.com">contact@horseheadlakelodge.com</a> · <a href={'tel:'+SITE.phone}>{SITE.phoneDisplay}</a></p>
<nav aria-label="Lodge policies" style={{display:'flex',gap:20,flexWrap:'wrap',marginTop:32,textDecoration:'underline'}}><Link href="/privacy">Privacy policy</Link><Link href="/eula">End-user license agreement</Link></nav></article>}