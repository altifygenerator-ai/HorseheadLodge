create table pms_private.finance_trigger (
 fingerprint bytea primary key, expires_at timestamptz not null
);
alter table pms_private.finance_trigger enable row level security;
revoke all on pms_private.finance_trigger from public,anon,authenticated,service_role,horsehead_runtime;
create or replace function pms_private.run_finance_scan() returns bigint language plpgsql security invoker set search_path='' as $$
declare nonce text:=encode(extensions.gen_random_bytes(32),'hex');
begin
 delete from pms_private.finance_trigger where expires_at<=now();
 insert into pms_private.finance_trigger values(sha256(convert_to(nonce,'UTF8')),now()+interval '1 minute');
 return net.http_post(url:='https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1/horsehead-finance',
 headers:=jsonb_build_object('Content-Type','application/json','x-reader',nonce),
 body:='{}'::jsonb,timeout_milliseconds:=90000);
end; $$;
revoke all on function pms_private.run_finance_scan() from public,anon,authenticated,service_role,horsehead_runtime,horsehead_app;
delete from vault.secrets where name='hh_finance_trigger_v1';
