create function pms_private.initialize_test_hooks(config jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if session_user <> 'horsehead_app' or not exists (select 1 from pms_private.qbo_sandbox_connection where realm_id=config->>'realm') or not exists(select 1 from pms_private.sandbox_checkout_run where account_id=config->>'account' and outcome in ('paid_waiting_webhook','verified')) or coalesce(config->>'stripe','') !~ '^whsec_[A-Za-z0-9]+$' or length(coalesce(config->>'quickbooks',''))<8 then raise exception 'Sandbox configuration required'; end if;
 perform pg_advisory_xact_lock(7398041);
 if not exists(select 1 from vault.secrets where name='horsehead_sandbox_hooks_v1') then
 perform vault.create_secret(config::text,'horsehead_sandbox_hooks_v1','Staging webhook verification only');
 end if;
end;
$$;
revoke all on function pms_private.initialize_test_hooks(jsonb) from public,anon,authenticated,service_role;
grant execute on function pms_private.initialize_test_hooks(jsonb) to horsehead_app;
