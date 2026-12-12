-- Draft only. Apply after PMS-SCHEMA-DRAFT.sql in isolated PostgreSQL tests.
-- No Supabase Auth provisioning or public/client grants. Staff identity must be
-- bound to a verified auth subject by a trusted admin; never trust profile metadata.
begin;
set local search_path = pms_private, pg_catalog;
create table staff_member (
  id uuid primary key default gen_random_uuid(),
  auth_subject uuid not null unique,
  display_name text not null check (length(trim(display_name)) > 0),
  role text not null check (role in ('owner','technical','staff')),
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create table staff_permission (
  staff_id uuid not null references staff_member(id),
  capability text not null check (capability in (
    'calendar.read','calendar.write','reservations.read','reservations.write',
    'customers.read','customers.write','messages.read','messages.send','tours.write',
    'tasks.read','tasks.write','finance.read','finance.write','reports.read',
    'content.write','knowledge.write','integrations.manage','staff.manage','audit.read')),
  allowed boolean not null,
  primary key(staff_id,capability)
);
create table migration_batch (
  id uuid primary key default gen_random_uuid(),
  provider text not null, account_id text not null, snapshot_key text not null,
  snapshot_hash text not null, captured_at timestamptz not null,
  status text not null default 'staged' check (status in ('staged','reviewed','approved','reconciled')),
  unique(provider,account_id,snapshot_key)
);
create table migration_record (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references migration_batch(id),
  source_row_key text not null, provider_record_id text,
  record_type text not null, fingerprint text not null,
  -- Reference a protected raw archive, never a public object URL.
  archive_key text not null,
  status text not null default 'staged' check (status in ('staged','duplicate','review','approved','imported','rejected')),
  destination_id uuid, reviewed_by uuid references staff_member(id),
  unique(batch_id,source_row_key)
);
create table lead_source (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  intake_mode text not null default 'unverified' check (intake_mode in ('unverified','mail','web_form','api','manual')),
  enabled boolean not null default false,
  last_verified_at timestamptz,
  check (not enabled or (intake_mode <> 'unverified' and last_verified_at is not null))
);
create table inquiry (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customer(id), source_id uuid not null references lead_source(id),
  source_account text, external_id text,
  assigned_to uuid references staff_member(id),
  stage text not null default 'new' check (stage in ('new','contacted','tour_scheduled','tour_completed','proposal','contract_pending','payment_pending','won','lost','review')),
  occurred_at timestamptz not null,
  reservation_id uuid references reservation(id),
  automation_mode text not null default 'off' check (automation_mode in ('off','shadow','human','enabled')),
  check (stage <> 'won' or reservation_id is not null),
  unique(source_id,source_account,external_id)
);
create table contact_suppression (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('email','sms')),
  normalized_destination text not null,
  reason text not null, recorded_at timestamptz not null default now(),
  unique(channel,normalized_destination)
);
create table knowledge_revision (
  id uuid primary key default gen_random_uuid(),
  topic text not null, revision integer not null check (revision > 0),
  body text not null, state text not null default 'draft' check (state in ('draft','approved','retired')),
  approved_by uuid references staff_member(id), approved_at timestamptz,
  unique(topic,revision),
  check (state <> 'approved' or (approved_by is not null and approved_at is not null))
);
create unique index knowledge_one_active on knowledge_revision(topic) where state='approved';
create table operation_task (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid references reservation(id), resource_id text references resource(id),
  assigned_to uuid references staff_member(id),
  kind text not null check (kind in ('housekeeping','maintenance','tour','guest_service','wedding','follow_up','other')),
  title text not null, due_at timestamptz,
  status text not null default 'open' check (status in ('open','in_progress','done','cancelled')),
  completed_at timestamptz,
  check (status <> 'done' or completed_at is not null)
);
create table financial_checkpoint (
  reservation_id uuid primary key references reservation(id),
  -- One canonical aggregate per reservation, not one row per webhook.
  provider text not null, provider_account_id text not null, canonical_key text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  contract_cents bigint not null check (contract_cents >= 0),
  net_collected_cents bigint not null check (net_collected_cents >= 0),
  verified_at timestamptz not null, disputed boolean not null default false,
  unique(provider,provider_account_id,canonical_key)
);
create table installment (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references reservation(id),
  ordinal integer not null check (ordinal > 0), due_on date,
  required_cents bigint not null check (required_cents > 0),
  label text not null, unique(reservation_id,ordinal)
);
create table calendar_origin (
  allocation_id uuid primary key references allocation(id),
  mapping_id uuid not null references channel_mapping(id),
  origin_event_id text not null,
  origin_verified boolean not null default false,
  unique(mapping_id,origin_event_id)
);
create index task_due on operation_task(status,due_at);
create index inquiry_work on inquiry(stage,assigned_to,occurred_at);
alter table staff_member enable row level security;
alter table staff_permission enable row level security;
alter table migration_batch enable row level security;
alter table migration_record enable row level security;
alter table lead_source enable row level security;
alter table inquiry enable row level security;
alter table contact_suppression enable row level security;
alter table knowledge_revision enable row level security;
alter table operation_task enable row level security;
alter table financial_checkpoint enable row level security;
alter table installment enable row level security;
alter table calendar_origin enable row level security;
revoke all on all tables in schema pms_private from public;
commit;
