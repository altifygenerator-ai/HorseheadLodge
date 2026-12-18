create table if not exists pms_private.outlook_history (
 message_id text primary key, folder text not null, thread_id text, internet_id text,
 received_at timestamptz not null, sender text, subject text, body_text text,
 has_attachments boolean, archived_at timestamptz not null default now(),
 outbound_allowed boolean not null default false check(not outbound_allowed));
alter table pms_private.outlook_history enable row level security;
revoke all on pms_private.outlook_history from public,anon,authenticated;
create index if not exists outlook_history_threads on pms_private.outlook_history(thread_id);
create table if not exists pms_private.outlook_history_cursor(folder text primary key, before_at timestamptz not null);
alter table pms_private.outlook_history_cursor enable row level security;
revoke all on pms_private.outlook_history_cursor from public,anon,authenticated;