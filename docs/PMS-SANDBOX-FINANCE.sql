create extension if not exists pg_cron;
create extension if not exists pg_net;
create table pms_private.finance_test (
 kind text primary key check(kind in ('partial','dispute','payout')),
 run uuid unique not null default gen_random_uuid(),
 account text not null, realm text not null, customer text not null,
 intent text unique, invoice text unique, payment text unique, refund text unique, receipt text unique, payout text unique,
 started timestamptz not null default now(), busy_until timestamptz
);
create table pms_private.finance_check (
 key text primary key, data jsonb not null default '{}', checked_at timestamptz,
 failure text, attempted_at timestamptz, lease_until timestamptz
);
insert into pms_private.finance_check(key) values('worker');
alter table pms_private.finance_check enable row level security;
alter table pms_private.finance_test enable row level security;
revoke all on pms_private.finance_check,pms_private.finance_test from public,anon,authenticated,service_role,horsehead_runtime;
grant select on pms_private.finance_check to horsehead_runtime;
grant select,insert,update on pms_private.finance_test to horsehead_runtime;
create policy finance_read on pms_private.finance_check for select to horsehead_runtime using(true);
create policy finance_test_runtime on pms_private.finance_test to horsehead_runtime using(true) with check(true);
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'hh_finance_trigger_v1');
create function pms_private.install_sandbox_reader(cfg jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 if session_user <> 'horsehead_app' or coalesce(cfg->>'key','') !~ '^(sk|rk)_test_' or
 not exists(select 1 from pms_private.sandbox_bridge where account_id=cfg->>'account' and realm_id=cfg->>'realm' and state='bridge_reconciled') then raise exception 'invalid sandbox'; end if;
 perform pg_advisory_xact_lock(709363);
 if not exists(select 1 from vault.secrets where name='hh_finance_read_v1') then
 perform vault.create_secret(cfg::text,'hh_finance_read_v1','Horsehead sandbox only');
 end if;
end; $$;
revoke all on function pms_private.install_sandbox_reader(jsonb) from public,anon,authenticated,service_role;
grant execute on function pms_private.install_sandbox_reader(jsonb) to horsehead_app;
