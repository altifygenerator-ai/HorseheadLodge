begin;
-- Test runs are deliberately separate from customer, reservation, allocation and payment ledgers.
create table pms_private.sandbox_checkout_run (
 id uuid primary key,
 staff_email text not null,
 account_id text not null check(account_id ~ '^acct_[A-Za-z0-9]+$'),
 amount_cents integer not null default 100 check(amount_cents=100),
 session_id text unique,
 payment_intent_id text unique,
 outcome text not null default 'created' check(outcome in ('created','checkout_open','not_paid','expired','paid_waiting_webhook','verified','review')),
 reason text not null default 'not_checked',
 created_at timestamptz not null default now(),
 checked_at timestamptz,
 check(outcome<>'verified' or (session_id is not null and payment_intent_id is not null and checked_at is not null))
);
alter table pms_private.sandbox_checkout_run enable row level security;
revoke all on pms_private.sandbox_checkout_run from public;
commit;
