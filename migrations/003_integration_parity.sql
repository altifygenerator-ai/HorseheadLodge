begin;

-- Two independent reservations may share a tour slot. Preserve the old
-- single-lane guarantee for each lane; existing rows are placed in lane 1.
alter table venue_tour_hours add column if not exists capacity smallint not null default 2 check (capacity between 1 and 2);
alter table venue_tours add column if not exists slot_lane smallint not null default 1 check (slot_lane between 1 and 2);
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid='venue_tours'::regclass and contype='x' and conname <> 'venue_tours_lane_exclusion' and pg_get_constraintdef(oid) ilike '%tstzrange(starts_at, ends_at%' loop
    execute format('alter table venue_tours drop constraint %I',c.conname);
  end loop;
end $$;
alter table venue_tours add constraint venue_tours_lane_exclusion exclude using gist
  (int4range(slot_lane::integer,slot_lane::integer+1,'[)') with &&,
   tstzrange(starts_at,ends_at,'[)') with &&)
  where (status in ('scheduled','confirmed','attended'));
alter table venue_tours drop constraint if exists venue_tours_source_check;
alter table venue_tours add constraint venue_tours_source_check check(source in ('direct','agent','staff','legacy'));
create unique index if not exists venue_tours_provider_id on venue_tours(outlook_id) where outlook_id is not null;

-- Imported data is not part of the live lead/automation pipeline.
create table if not exists venue_legacy_leads (
  legacy_key text primary key, snapshot text not null, row_no integer not null,
  name text, email text, phone_raw text, email_is_marketplace_relay boolean not null default false,
  source_raw text, stage_raw text, salesperson_raw text, inquiry_date date,
  appointment_date date, appointment_outcome_raw text, event_type_raw text,
  budget_raw text, booked_date_unverified text, event_date_unverified text,
  imported_at timestamptz not null default now(),
  outbound_allowed boolean not null default false check (not outbound_allowed)
);
create index if not exists venue_legacy_leads_email on venue_legacy_leads(email);
create table if not exists venue_legacy_tours (
  legacy_key text primary key, snapshot text not null, name text not null, email text, phone_raw text,
  source_raw text, starts_at timestamptz not null, ends_at timestamptz not null check(ends_at>starts_at),
  status text not null default 'pending' check(status in ('pending','reconciled','canceled')),
  provider_event_id text, live_tour_id uuid references venue_tours,
  imported_at timestamptz not null default now()
);
create index if not exists venue_legacy_tours_range on venue_legacy_tours using gist(tstzrange(starts_at,ends_at,'[)'));
create table if not exists venue_calendar_review (
  tour_id uuid primary key references venue_tours,
  issue text not null, observed_start timestamptz, observed_end timestamptz,
  first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- SMS does not infer consent from the presence of a telephone number.
create table if not exists venue_sms_contacts (
  phone text primary key check(phone ~ '^\+[1-9][0-9]{7,14}$'),
  lead_id uuid references venue_leads,
  opt_in_at timestamptz, opted_out_at timestamptz, consent_source text,
  touch_version integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists venue_sms_contact_lead on venue_sms_contacts(lead_id) where lead_id is not null;
create table if not exists venue_sms_messages (
  id uuid primary key default gen_random_uuid(), phone text not null references venue_sms_contacts,
  provider_sid text unique, direction text not null check(direction in ('inbound','outbound')),
  body text not null, status text not null,
  job_id uuid unique references venue_jobs, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists venue_sms_messages_phone on venue_sms_messages(phone,created_at);
alter table venue_jobs drop constraint if exists venue_jobs_kind_check;
alter table venue_jobs add constraint venue_jobs_kind_check
  check(kind in ('respond','follow_up','tour_sync','email','tour_outcome','sms','sms_reply'));

-- Separate staff identities; no accounts or usable passwords ship with the code.
create table if not exists venue_staff_users (
  email text primary key check(email=lower(email)), name text not null,
  role text not null check(role in ('owner','manager','staff')), password_hash text not null,
  session_version integer not null default 1, enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists venue_staff_login_limits (
  key text primary key, attempts integer not null, expires_at timestamptz not null
);
create table if not exists venue_staff_audit (
  id bigint generated always as identity primary key, actor text not null,
  action text not null, created_at timestamptz not null default now()
);
create table if not exists venue_email_deliveries (
  job_id uuid primary key references venue_jobs, lead_id uuid references venue_leads,
  recipient text not null, subject text not null, body text not null, provider_id text,
  status text not null default 'prepared', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists venue_integration_health (
  key text primary key, status text not null, checked_at timestamptz not null default now()
);

alter table venue_legacy_leads enable row level security;
alter table venue_legacy_tours enable row level security;
alter table venue_calendar_review enable row level security;
alter table venue_sms_contacts enable row level security;
alter table venue_sms_messages enable row level security;
alter table venue_staff_users enable row level security;
alter table venue_staff_audit enable row level security;
alter table venue_staff_login_limits enable row level security;
alter table venue_email_deliveries enable row level security;
alter table venue_integration_health enable row level security;
commit;
