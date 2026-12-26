import {coexistenceRequested} from '@/lib/venue/public-shadow-policy.mjs';
import {graphConfigured,calendarConfigured} from '@/lib/venue/graph';
import { sameSecret } from '@/lib/venue/access';
import { database } from '@/lib/venue/db';
import { reviewCalendar } from '@/lib/venue/calendar-review';
import { pollMailbox, runJobs } from '@/lib/venue/worker';
import {previewShadowStart} from '@/lib/venue/outlook-shadow';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export async function GET(request: Request) {
  if(coexistenceRequested())return new Response(null,{status:404});
  const bearer = request.headers.get('authorization')?.replace(/^Bearer /i, '') ?? '';
  if (!sameSecret(bearer, process.env.CRON_SECRET)) return new Response(null, { status: 401 });
  const start = Date.now();
  let ingested: number | null = null;
  try {
    ingested = await pollMailbox();
  } catch {
    // Process existing jobs even when Outlook polling has an issue.
  }
  const health = async (key:string,status:string)=> {
    await database()`insert into venue_integration_health(key,status) values(${key},${status}) on conflict(key) do update set status=excluded.status,checked_at=now()`;
  };
  const startAt=process.env.VERCEL_ENV==='preview'?await previewShadowStart():process.env.HORSEHEAD_INBOX_START_AT;
  await health('outlook_intake',ingested===null?'error':graphConfigured()&&process.env.HORSEHEAD_GRAPH_INQUIRY_FOLDER_ID&&startAt?'checked':'not configured');
  let reviewed=0;
  if(Date.now()-start<18000)try {reviewed=await reviewCalendar();await health('calendar_review',process.env.HORSEHEAD_CALENDAR_REVIEW_ENABLED==='true'?(calendarConfigured()?'checked':'not configured'):'disabled');}
  catch{await health('calendar_review','error');}
  const processed = await runJobs(Math.max(1000, 38_000 - (Date.now() - start)));
  return Response.json({ ingested, processed, reviewed }, { status: ingested === null ? 503 : 200 });
}
