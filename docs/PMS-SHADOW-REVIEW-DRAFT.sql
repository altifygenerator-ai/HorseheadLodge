begin;
-- Derived, identifier-only results. Never updates the actual reservation ledger.
create table pms_private.shadow_payment_review (
 provider text not null, account_id text not null, event_id text not null,
 payment_reference text, reservation_id uuid references pms_private.reservation(id),
 currency text, verified_cents bigint check(verified_cents>=0),
 outcome text not null check(outcome in ('would_confirm','await_payment','already_confirmed','review','not_linked')),
 reason text not null, verified_at timestamptz not null default now(),
 primary key(provider,account_id,event_id),
 foreign key(provider,account_id,event_id) references pms_private.webhook_inbox(provider,account_id,event_id)
);
alter table pms_private.shadow_payment_review enable row level security;
revoke all on pms_private.shadow_payment_review from public;
commit;
