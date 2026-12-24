begin;
-- This is a staff-only handoff, not new consent and not an outbound job.
create schema if not exists pms_private;
create table if not exists pms_private.sms_handoff (
 phone text primary key references public.venue_sms_contacts(phone),
 latest_message uuid not null references public.venue_sms_messages(id),
 opened_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 resumed_at timestamptz,
 resumed_by text,
 check ((resumed_at is null)=(resumed_by is null))
);
create table if not exists pms_private.sms_handoff_alert (
 message_id uuid primary key references public.venue_sms_messages(id),
 phone text not null references public.venue_sms_contacts(phone),
 created_at timestamptz not null default now(),
 acknowledged_at timestamptz,
 acknowledged_by text,
 check ((acknowledged_at is null)=(acknowledged_by is null))
);
-- Optional internal Scott alert delivery. Pending work is recent-only and
-- never retried after an ambiguous provider submission.
alter table pms_private.sms_handoff_alert add column if not exists forward_state text not null default 'pending' check(forward_state in ('pending','submission_pending','submitted','uncertain'));
alter table pms_private.sms_handoff_alert add column if not exists forward_attempted_at timestamptz;
alter table pms_private.sms_handoff_alert add column if not exists forward_sid text;
create unique index if not exists sms_handoff_forward_sid on pms_private.sms_handoff_alert(forward_sid) where forward_sid is not null;
alter table pms_private.sms_handoff enable row level security;
alter table pms_private.sms_handoff_alert enable row level security;
revoke all on pms_private.sms_handoff,pms_private.sms_handoff_alert from public;
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  revoke all on pms_private.sms_handoff,pms_private.sms_handoff_alert from anon;
 end if;
 if exists(select 1 from pg_roles where rolname='authenticated') then
  revoke all on pms_private.sms_handoff,pms_private.sms_handoff_alert from authenticated;
 end if;
 if exists(select 1 from pg_roles where rolname='horsehead_runtime') then
  grant usage on schema pms_private to horsehead_runtime;
  grant select,insert,update on pms_private.sms_handoff,pms_private.sms_handoff_alert to horsehead_runtime;
  drop policy if exists sms_handoff_runtime on pms_private.sms_handoff;
  drop policy if exists sms_handoff_alert_runtime on pms_private.sms_handoff_alert;
  create policy sms_handoff_runtime on pms_private.sms_handoff for all to horsehead_runtime using(true) with check(true);
  create policy sms_handoff_alert_runtime on pms_private.sms_handoff_alert for all to horsehead_runtime using(true) with check(true);
 end if;
end $$;
commit;
