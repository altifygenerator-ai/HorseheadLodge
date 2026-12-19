alter table pms_private.sandbox_checkout_run
 add column stripe_history_id text unique,
 add column stripe_history_at timestamptz,
 add column books_read_at timestamptz,
 add column refund_started_at timestamptz,
 add column refund_verified_at timestamptz,
 add column refund_id text unique,
 add constraint refund_guard check(refund_verified_at is null or (refund_started_at is not null and refund_id is not null));
