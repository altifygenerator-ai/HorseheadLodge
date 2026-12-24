begin;
insert into public.venue_staff_users(email,role,enabled,session_version) values
('native-owner@fixture.invalid','owner',true,2),('native-manager@fixture.invalid','manager',true,1),('native-staff@fixture.invalid','staff',true,1),('native-disabled@fixture.invalid','owner',false,1);
insert into pms_private.webhook_inbox(provider,account_id,event_id,event_type,entity_id,state) values
('stripe','acct_fixture','evt_checked','checkout.session.completed','cs_test_checked','processed'),
('stripe','acct_fixture','evt_retry','charge.refunded','ch_test','pending'),
('stripe','acct_other','evt_wrong','checkout.session.completed','cs_test_wrong','pending'),
('quickbooks','acct_fixture','evt_qbo','qbo.invoice.update.v1','123','pending');
do $$begin
 if (select count(*) from pms_private.native_cabin_delivery_candidates('acct_fixture'))<>2 then raise exception 'Independent account scoped cursor failed';end if;
 perform pms_private.native_cabin_delivery_record('acct_fixture','evt_checked','not_native',null);
 perform pms_private.native_cabin_delivery_record('acct_fixture','evt_checked','review',null);
 if (select outcome from pms_private.native_cabin_webhook_review where event_id='evt_checked')<>'not_native' then raise exception 'Terminal delivery result changed';end if;
 perform pms_private.native_cabin_delivery_record('acct_fixture','evt_retry','retry',null);
 if exists(select from pms_private.native_cabin_delivery_candidates('acct_fixture')) then raise exception 'Retry backoff bypassed';end if;
 update pms_private.native_cabin_webhook_review set checked_at=now()-interval '6 minutes' where event_id='evt_retry';
 if (select count(*) from pms_private.native_cabin_delivery_candidates('acct_fixture'))<>1 then raise exception 'Retry not eligible';end if;
 perform pms_private.native_cabin_delivery_record('acct_fixture','evt_wrong','review',null);
 if exists(select from pms_private.native_cabin_webhook_review where event_id='evt_wrong') then raise exception 'Cross account receipt accepted';end if;
 perform pms_private.native_cabin_review_list('native-owner@fixture.invalid',2);
 perform pms_private.native_cabin_review_list('native-manager@fixture.invalid',1);
 begin perform pms_private.native_cabin_review_list('native-owner@fixture.invalid',1);raise exception 'Stale session';exception when insufficient_privilege then null;end;
 begin perform pms_private.native_cabin_review_list('native-staff@fixture.invalid',1);raise exception 'Staff bypass';exception when insufficient_privilege then null;end;
 begin perform pms_private.native_cabin_review_list('native-disabled@fixture.invalid',1);raise exception 'Disabled bypass';exception when insufficient_privilege then null;end;
 if has_function_privilege('anon','pms_private.native_cabin_review_list(text,integer)','EXECUTE') or has_function_privilege('authenticated','pms_private.native_cabin_delivery_record(text,text,text,uuid)','EXECUTE') then raise exception 'Public grant';end if;
end $$;
rollback;
