-- Review-only PostgreSQL schema design. NOT applied; use a dedicated test database.
-- Private schema must not be exposed via PostgREST. Grant narrowly to the future server role.
begin;
create extension if not exists btree_gist;
create schema pms_private;
revoke all on schema pms_private from public;
set local search_path = pms_private, public, extensions, pg_catalog;

create table resource (
  id text primary key, name text not null,
  kind text not null check (kind in ('lodging','event')),
  active boolean not null default false,
  settings jsonb not null default '{}'::jsonb
);
create table customer (
  id uuid primary key default gen_random_uuid(),
  name text not null, email text, phone text,
  created_at timestamptz not null default now()
);
create table reservation (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customer(id),
  kind text not null check (kind in ('cabin','wedding','external','maintenance')),
  state text not null check (state in ('inquiry','held','confirmed','cancelled','expired','review')),
  source text not null, source_account text, external_id text,
  currency text not null default 'USD',
  required_cents bigint check (required_cents > 0),
  hold_expires_at timestamptz, contract_required boolean not null default false,
  contract_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  check (state <> 'held' or hold_expires_at is not null),
  unique(source,source_account,external_id)
);
create table allocation (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references reservation(id),
  resource_id text not null references resource(id),
  start_date date not null, end_date date not null,
  state text not null check (state in ('held','confirmed','external','maintenance','released','cancelled')),
  check (start_date < end_date),
  -- A hold remains blocking until explicitly released transactionally. No wall-clock predicate.
  exclude using gist (resource_id with =, daterange(start_date,end_date,'[)') with &&)
    where (state in ('held','confirmed','external','maintenance'))
);
create index allocation_reservation on allocation(reservation_id);
create table payment_reference (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references reservation(id),
  provider text not null check (provider in ('stripe','quickbooks')),
  provider_account_id text not null, reference text not null,
  unique(provider,provider_account_id,reference)
);
create table integration_event (
  id uuid primary key default gen_random_uuid(),
  provider text not null, account_id text not null, event_id text not null,
  received_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','processing','processed','review','failed')),
  attempts integer not null default 0, last_error_code text,
  unique(provider,account_id,event_id)
);
create table payment_snapshot (
  id uuid primary key default gen_random_uuid(),
  payment_reference_id uuid not null references payment_reference(id),
  integration_event_id uuid not null unique references integration_event(id),
  net_paid_cents bigint not null check (net_paid_cents >= 0),
  currency text not null, verified_at timestamptz not null,
  disputed boolean not null default false, reversed boolean not null default false
);
create table channel_mapping (
  id uuid primary key default gen_random_uuid(),
  resource_id text not null references resource(id),
  provider text not null, account_id text not null, listing_id text not null,
  enabled boolean not null default false, last_success_at timestamptz,
  sync_status text not null default 'not_connected',
  unique(provider,account_id,listing_id)
);
create table sync_conflict (
  id uuid primary key default gen_random_uuid(),
  mapping_id uuid references channel_mapping(id),
  reservation_id uuid references reservation(id), detail jsonb not null,
  detected_at timestamptz not null default now(), resolved_at timestamptz
);
create table tour (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customer(id),
  starts_at timestamptz not null, ends_at timestamptz not null,
  status text not null, source text, external_id text,
  check (starts_at < ends_at)
);
create table mailbox (
  id uuid primary key default gen_random_uuid(),
  address text not null, provider text not null, provider_account_id text not null,
  sync_cursor text, last_synced_at timestamptz, sending_enabled boolean not null default false,
  unique(provider,provider_account_id,address)
);
create table message_archive (
  id uuid primary key default gen_random_uuid(),
  mailbox_id uuid not null references mailbox(id),
  provider_message_id text not null, provider_thread_id text,
  internet_message_id text, direction text not null check (direction in ('inbound','outbound')),
  sender text not null, recipients jsonb not null, subject text, body_text text,
  attachment_metadata jsonb not null default '[]'::jsonb,
  occurred_at timestamptz not null,
  unique(mailbox_id,provider_message_id)
);
create index archive_thread on message_archive(mailbox_id,provider_thread_id,occurred_at);
create table audit_event (
  id uuid primary key default gen_random_uuid(),
  actor_id text not null, action text not null, entity_type text not null, entity_id text not null,
  detail jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
alter table resource enable row level security;
alter table customer enable row level security;
alter table reservation enable row level security;
alter table allocation enable row level security;
alter table payment_reference enable row level security;
alter table integration_event enable row level security;
alter table payment_snapshot enable row level security;
alter table channel_mapping enable row level security;
alter table sync_conflict enable row level security;
alter table tour enable row level security;
alter table mailbox enable row level security;
alter table message_archive enable row level security;
alter table audit_event enable row level security;
revoke all on all tables in schema pms_private from public;
commit;
