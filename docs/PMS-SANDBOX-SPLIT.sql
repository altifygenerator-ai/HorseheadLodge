alter table pms_private.sandbox_bridge
 add column split_started_at timestamptz,
 add column split_invoice text,
 add column split_deposit text,
 add column split_final text,
 add column split_verified_at timestamptz;

