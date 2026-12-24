import { readFile } from 'node:fs/promises';
import postgres from 'postgres';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the intended environment.');
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
try {
  for (const name of ['001_venue_automation.sql', '002_public_venue_answers.sql', '003_integration_parity.sql', '004_sms_handoff.sql']) {
    const applied = await sql`select to_regclass('public.venue_state') as state`;
    if (applied[0].state) {
      const [seen] = await sql`select value from venue_state where key=${'migration:' + name}`;
      if (seen) continue;
    }
    const source = await readFile(new URL('../migrations/' + name, import.meta.url), 'utf8');
    const contents = source.replace(/^begin;\s*/i, '').replace(/\s*commit;\s*$/i, '');
    await sql.begin(async tx => {
      await tx`select pg_advisory_xact_lock(7649862)`;
      const [state] = await tx`select to_regclass('public.venue_state') as state`;
      if (state.state) {
        const [seen] = await tx`select value from venue_state where key=${'migration:' + name}`;
        if (seen) return;
      }
      await tx.unsafe(contents).simple();
      await tx`insert into venue_state (key,value) values (${'migration:' + name}, now()::text)`;
    });
    console.log('Applied ' + name);
  }
} finally {
  await sql.end();
}
