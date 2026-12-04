import { readFile } from 'node:fs/promises';
import postgres from 'postgres';

const [mode, path] = process.argv.slice(2);
if (!['--check','--apply','--template'].includes(mode) || (mode !== '--template' && !path)) {
  throw new Error('Usage: npm run venue:import -- --template | --check FILE | --apply FILE');
}
const snapshot = JSON.parse(await readFile(new URL('../knowledge/published-event-dates.json', import.meta.url), 'utf8'));
if (mode === '--template') {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone:'America/Chicago', dateStyle:'short' }).format(new Date());
  const template = JSON.stringify({
    capturedOn: snapshot.capturedOn,
    windows: snapshot.windows.filter(row => row.start >= today).map(row => ({
      key: 'public:' + row.start + ':' + row.end,
      startDate:row.start, endDate:row.end, startTime:'', endTime:'',
      label:'', resources:[], priceCents:row.priceCents, depositCents:null,
      state:'open', include:false, listed:true,
    })),
  }, null, 2);
  await new Promise((resolve, reject) => process.stdout.write(template + '\n', error => error ? reject(error) : resolve()));
  process.exit(0);
}
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the intended environment.');
const entries = JSON.parse(await readFile(path, 'utf8')).windows;
if (!Array.isArray(entries) || !entries.length || entries.length > 2000 ||
    entries.some(entry => !entry || typeof entry !== 'object' || typeof entry.include !== 'boolean')) {
  throw new Error('Provide between 1 and 2,000 windows with an explicit include flag.');
}
const rows = entries.filter(row => row.include);
if (!rows.length) throw new Error('No windows are selected for import.');
const keys = new Set();
const dayOk = day => typeof day === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day + 'T');
const clockOk = time => typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
const moneyOk = cents => Number.isInteger(cents) && cents >= 0 && cents <= 50_000_000;
for (const row of rows) {
  const key = row.key;
  if (typeof key !== 'string' || !/^[a-z0-9:_.-]{1,120}$/i.test(key) || keys.has(key)) throw new Error('Each selected window needs a unique import key.');
  keys.add(key);
  if (!dayOk(row.startDate) || !dayOk(row.endDate) || !clockOk(row.startTime) || !clockOk(row.endTime) ||
      row.startDate + row.startTime >= row.endDate + row.endTime ||
      typeof row.label !== 'string' || !row.label.trim() || row.label.length > 120 ||
      !Array.isArray(row.resources) || !row.resources.length ||
      row.resources.some(resource => typeof resource !== 'string') || new Set(row.resources).size !== row.resources.length ||
      !moneyOk(row.priceCents) || (row.depositCents != null && (!moneyOk(row.depositCents) ||
        row.depositCents <= 0 || row.depositCents > row.priceCents)) ||
      !['open','held','booked'].includes(row.state) || typeof row.listed !== 'boolean' ||
      (row.state === 'held' && (!dayOk(row.holdEndDate) || !clockOk(row.holdEndTime)))) {
    throw new Error('Enter confirmed times, resource IDs, rates, and hold expiry for ' + key + '.');
  }
}
const sql = postgres(process.env.DATABASE_URL, {max:1, prepare:false});
const dryRun = Symbol();
let considered = 0;
try {
  await sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(7649861)`;
    const ids = new Set((await tx`select id from venue_resources`).map(resource=>resource.id));
    for (const row of rows.sort((a,b)=>Number(a.state==='open')-Number(b.state==='open'))) {
      const key = 'inventory-import:' + row.key;
      const [existing] = await tx`select value from venue_state where key=${key}`;
      if (existing) continue;
      if (row.resources.some(resource=>!ids.has(resource))) throw new Error('Unknown resource in ' + row.key + '.');
      const expireInput = row.state==='held' ? row.holdEndDate+'T'+row.holdEndTime : null;
      const [times] = await tx`
        select ${row.startDate+'T'+row.startTime}::timestamp at time zone 'America/Chicago' as start,
          ${row.endDate+'T'+row.endTime}::timestamp at time zone 'America/Chicago' as finish,
          ${expireInput}::timestamp at time zone 'America/Chicago' as expiration`;
      if (times.start >= times.finish || (times.expiration && times.expiration <= new Date())) {
        throw new Error('Invalid time or expired hold in ' + row.key + '.');
      }
      const [conflict] = await tx`
        select id from venue_event_windows
        where resources && ${row.resources}::text[]
          and tstzrange(starts_at,ends_at,'[)') && tstzrange(${times.start},${times.finish},'[)')
          and ((state='booked' or (state='held' and expires_at>now())) or
            (state='open' and ${row.state==='open'} and starts_at=${times.start} and ends_at=${times.finish} and label=${row.label}))
        union all
        select id from venue_tours where ${row.state!=='open'} and 'tour'=any(${row.resources}::text[])
          and status in ('scheduled','confirmed') and tstzrange(starts_at,ends_at,'[)') && tstzrange(${times.start},${times.finish},'[)')
        union all
        select null::uuid as id from venue_legacy_tours where ${row.state!=='open'} and 'tour'=any(${row.resources}::text[])
          and status='pending' and tstzrange(starts_at,ends_at,'[)') && tstzrange(${times.start},${times.finish},'[)')
        limit 1`;
      if (conflict) throw new Error('Overlapping booking, hold, or duplicate offer for ' + row.key + '.');
      const [inserted] = await tx`
        insert into venue_event_windows (label,starts_at,ends_at,resources,price_cents,deposit_cents,public_listing,state,expires_at)
        values (${row.label.trim()},${times.start},${times.finish},${row.resources},${row.priceCents},
          ${row.depositCents??null},${row.listed},${row.state},${times.expiration}) returning id`;
      await tx`insert into venue_state (key,value) values (${key},${inserted.id})`;
      considered++;
    }
    if (mode==='--check') throw dryRun;
  });
} catch (error) {
  if (error!==dryRun) throw error;
} finally {
  await sql.end();
}
console.log(mode==='--check' ? 'Validated ' + considered + ' new windows. No changes saved.' : 'Imported ' + considered + ' new windows.');
