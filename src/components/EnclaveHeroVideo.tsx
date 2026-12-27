'use client';
import {useEffect,useRef,useState} from 'react';

// The original lodge background footage is locally hosted with the visual
// track only. Start motion only when the clip is visible and appropriate.
export function EnclaveHeroVideo(){
 const video=useRef<HTMLVideoElement>(null);
 const pausedByGuest=useRef(false);
 const explicitPlay=useRef(false);
 const [playing,setPlaying]=useState(false),[failed,setFailed]=useState(false);
 useEffect(()=>{
  const el=video.current;if(!el)return;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const saveData=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData===true;
  let visible=false;
  const sync=()=>{
   if(visible&&document.visibilityState==='visible'&&!pausedByGuest.current&&((!motion.matches&&!saveData)||explicitPlay.current))void el.play().catch(()=>{});
   else el.pause();
  };
  const listener=()=>{explicitPlay.current=false;sync()};
  const observer=typeof IntersectionObserver!=='undefined'?new IntersectionObserver(([entry])=>{
   visible=Boolean(entry?.isIntersecting&&entry.intersectionRatio>=.25);sync();
  },{threshold:[0,.25]}):null;
  if(observer)observer.observe(el);else{visible=true;sync()}
  motion.addEventListener('change',listener);document.addEventListener('visibilitychange',sync);
  return()=>{observer?.disconnect();motion.removeEventListener('change',listener);document.removeEventListener('visibilitychange',sync);el.pause()};
 },[]);
 const toggle=()=>{
  const el=video.current;if(!el)return;
  if(!el.paused){pausedByGuest.current=true;explicitPlay.current=false;el.pause()}
  else{pausedByGuest.current=false;explicitPlay.current=true;void el.play().catch(()=>{})}
 };
 return <div className="enclave-feature-video">
  <video ref={video} className="enclave-hero-clip" width={540} height={960} poster="/videos/enclave-hero-poster.jpg" preload="none" muted playsInline loop aria-label="Original video of an intimate event at The Enclave" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onError={()=>{setPlaying(false);setFailed(true)}}>
   <source src="/videos/enclave-hero.mp4" type="video/mp4"/>
  </video>
  {!failed&&<button type="button" className="enclave-video-toggle" onClick={toggle} aria-label={playing?'Pause Enclave video':'Play Enclave video'}><span aria-hidden="true">{playing?'❚❚':'▶'}</span><span>{playing?'Pause':'Play'}</span></button>}
 </div>
}
