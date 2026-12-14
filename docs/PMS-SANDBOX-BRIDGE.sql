create table pms_private.sandbox_bridge (
 run_id uuid primary key references pms_private.sandbox_checkout_run(id),
 account_id text not null, intent_id text not null, realm_id text not null,
 customer_id text, invoice_id text, payment_id text,
 state text not null default 'started',started_at timestamptz not null default now(),
 lease_until timestamptz, checked_at timestamptz,
 gross_cents integer not null default 100 check(gross_cents=100),
 fee_cents integer check(fee_cents between 0 and 100),
 unique(account_id,intent_id), unique(realm_id,invoice_id),unique(realm_id,payment_id)
);
alter table pms_private.sandbox_bridge enable row level security;
revoke all on pms_private.sandbox_bridge from public,anon,authenticated,service_role,horsehead_runtime;
grant select,insert,update on pms_private.sandbox_bridge to horsehead_runtime;
create policy sandbox_bridge_runtime on pms_private.sandbox_bridge for all to horsehead_runtime using(true) with check(true);
