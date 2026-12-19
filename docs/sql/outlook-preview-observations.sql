create table if not exists pms_private.outlook_capture(
 external_id text primary key, folder text not null, source text not null, received_at timestamptz not null,
 subject text not null, reply_address text, decision text not null, draft text, recorded_at timestamptz default now());
create table if not exists pms_private.outlook_window(
 external_id text not null, starts_at timestamptz not null, ends_at timestamptz not null check(ends_at>starts_at),
 state text not null check(state in ('busy','missing','moved')), seen_at timestamptz not null,
 primary key(external_id,starts_at,ends_at));
create table if not exists pms_private.outlook_run(
 id uuid primary key default gen_random_uuid(), started_at timestamptz default clock_timestamp(), origin text not null, outcome text not null default 'running',
 finished_at timestamptz, imported int, busy int);
revoke all on pms_private.outlook_capture,pms_private.outlook_window,pms_private.outlook_run from public,anon,authenticated;
alter table pms_private.outlook_capture enable row level security;
alter table pms_private.outlook_window enable row level security;
alter table pms_private.outlook_run enable row level security;
grant select,insert on pms_private.outlook_capture to horsehead_runtime;
create policy horsehead_server_only on pms_private.outlook_capture to horsehead_runtime using(true) with check(true);
grant select,insert,update on pms_private.outlook_window to horsehead_runtime;
create policy horsehead_server_only on pms_private.outlook_window to horsehead_runtime using(true) with check(true);
grant select,insert,update on pms_private.outlook_run to horsehead_runtime;
create policy horsehead_server_only on pms_private.outlook_run to horsehead_runtime using(true) with check(true);