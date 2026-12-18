'use server';
import {redirect} from 'next/navigation';
import {currentStaff} from '@/lib/venue/access';
import {enableShadowCapture,pauseShadowCapture,previewShadowAllowed,previewShadowStart} from '@/lib/venue/outlook-shadow';
import {pollMailbox} from '@/lib/venue/worker';

async function owner(){
  const staff=await currentStaff();
  if(!staff||staff.role!=='owner'||staff.email==='bootstrap')redirect('/operations');
}
const path='/operations/integrations/outlook?capture=';
export async function startCapture(){
  await owner();
  let result='review';
  try{if(await enableShadowCapture())result='enabled';}catch{/* fixed status only */}
  redirect(path+result);
}
export async function pauseCapture(){
  await owner();
  let result='review';
  try{if(await pauseShadowCapture())result='paused';}catch{/* fixed status only */}
  redirect(path+result);
}
export async function pollCapture(){
  await owner();
  let result='paused';
  try{
    if(previewShadowAllowed()&&await previewShadowStart()){
      await pollMailbox();
      result='checked';
    }
  }catch{result='review';}
  redirect(path+result);
}
