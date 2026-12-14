-- Sandbox OAuth only; no production tokens or credentials in the database.
begin;
create table pms_private.qbo_oauth_attempt (
  state_hash text primary key, staff_email text not null, staff_version integer not null,
  expires_at timestamptz not null, created_at timestamptz not null default now()
);
create table pms_private.qbo_sandbox_connection (
  realm_id text primary key check (realm_id ~ '^[0-9]{1,40}$'),
  token_ciphertext text not null, access_expires_at timestamptz not null,
  refresh_expires_at timestamptz not null, connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table pms_private.qbo_oauth_attempt enable row level security;
alter table pms_private.qbo_sandbox_connection enable row level security;
revoke all on pms_private.qbo_oauth_attempt,pms_private.qbo_sandbox_connection from public;
commit;
