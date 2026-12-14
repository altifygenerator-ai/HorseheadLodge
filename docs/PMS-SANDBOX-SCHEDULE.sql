drop function if exists pms_private.install_sandbox_reader(jsonb);
create or replace function pms_private.run_finance_scan() returns bigint language sql security invoker set search_path='' as $$
 select net.http_post(url:='https://jfvogwrrvvgzllnrxkgn.supabase.co/functions/v1/horsehead-finance',
 headers:=jsonb_build_object('Content-Type','application/json','x-reader',(select decrypted_secret from vault.decrypted_secrets where name='hh_finance_trigger_v1')),
 body:='{}'::jsonb,timeout_milliseconds:=90000)
$$;
revoke all on function pms_private.run_finance_scan() from public,anon,authenticated,service_role,horsehead_runtime,horsehead_app;
select cron.schedule('horsehead-sandbox-finance','*/10 * * * *','select pms_private.run_finance_scan()');
