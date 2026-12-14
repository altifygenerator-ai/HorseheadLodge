-- Disposable test only; no real account IDs or transactions.
begin;
insert into pms_private.webhook_inbox(provider,account_id,event_id,event_type,entity_id)
values ('stripe','acct_fixture','evt_fixture','payment_intent.succeeded','pi_fixture')
on conflict(provider,account_id,event_id) do nothing;
insert into pms_private.webhook_inbox(provider,account_id,event_id,event_type,entity_id)
values ('stripe','acct_fixture','evt_fixture','payment_intent.succeeded','pi_fixture')
on conflict(provider,account_id,event_id) do nothing;
insert into pms_private.webhook_inbox(provider,account_id,event_id,event_type,entity_id)
values ('quickbooks','123','evt_fixture','qbo.invoice.updated.v1','42');
do $$
begin
  if (select count(*) from pms_private.webhook_inbox where event_id='evt_fixture')<>2 then
    raise exception 'Incorrect provider-scoped event deduplication';
  end if;
  if exists(select 1 from pms_private.webhook_inbox where event_id='evt_fixture' and state<>'pending') then
    raise exception 'Notification was processed instead of queued';
  end if;
end $$;
create role fixture_untrusted;
set local role fixture_untrusted;
do $$
begin
  begin
    perform 1 from pms_private.webhook_inbox;
    raise exception 'Untrusted role unexpectedly accessed webhook data';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
rollback;
