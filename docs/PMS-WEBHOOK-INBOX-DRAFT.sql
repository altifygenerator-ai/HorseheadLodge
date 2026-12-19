-- Sandbox only. Apply in a dedicated disposable database after PMS-SCHEMA-DRAFT.sql.
-- Queue minimal identifiers; never persist webhook bodies or payment card/customer data.
begin;
create table pms_private.webhook_inbox (
  provider text not null check (provider in ('stripe','quickbooks')),
  account_id text not null,
  event_id text not null,
  event_type text not null,
  entity_id text not null,
  received_at timestamptz not null default now(),
  state text not null default 'pending' check (state in ('pending','processing','processed','review','failed')),
  primary key(provider,account_id,event_id)
);
alter table pms_private.webhook_inbox enable row level security;
revoke all on pms_private.webhook_inbox from public;
commit;
