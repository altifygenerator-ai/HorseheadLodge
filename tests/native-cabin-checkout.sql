begin;
set local search_path=pms_private,public;
do $$
declare d date:=(now() at time zone 'America/Chicago')::date+10; rate uuid; req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); q record; start_row record; booking uuid; sid text:='cs_test_fixture1'; pi text:='pi_fixture1';
begin
 insert into resource(id,name,kind,active) values('native-fixture','Synthetic cabin','lodging',true);
 if exists(select from native_cabin_quote('native-fixture',d,d+2,2)) then raise exception 'Unapproved pricing displayed';end if;
 insert into native_cabin_rate_plan(resource_id,start_date,end_date,nightly_cents,cleaning_cents,tax_bps,tax_cleaning,min_nights,max_nights,max_guests,policy,owner_reference,approved_at,required_providers,enabled)
 values('native-fixture',d,d+30,10000,3000,1025,true,2,7,4,'Synthetic test terms only','fixture',now()-interval '1 minute',array['Airbnb','Find A Place'],true) returning id into rate;
 if exists(select from native_cabin_quote('native-fixture',d,d+2,2)) then raise exception 'Missing direct calendar accepted';end if;
 insert into lodge_feeds values('native-fixture','Airbnb','https://example.invalid/calendar1',now(),false),('native-fixture','Find A Place','https://example.invalid/calendar2',now(),false);
 select * into q from native_cabin_quote('native-fixture',d,d+2,2);
 if q.total<>25358 or q.lodging<>20000 or q.cleaning<>3000 or q.tax<>2358 then raise exception 'Quote total incorrect %',q.total;end if;
 if exists(select from native_cabin_quote('native-fixture',d,d+1,2)) or exists(select from native_cabin_quote('native-fixture',d,d+2,5)) then raise exception 'Policy not applied';end if;
 select * into start_row from native_cabin_start(req,'native-fixture',d,d+2,2,rate,q.approved_at,q.policy,q.total,'Test Guest','test@example.invalid','5551234567',repeat('a',64),repeat('b',64),'acct_fixture');
 booking:=start_row.booking_id;
 if (select state from reservation where id=booking)<>'held' or not exists(select from reservation where id=booking and customer_id is not null and contract_accepted_at is not null) then raise exception 'Native hold missing';end if;
 select * into start_row from native_cabin_start(req,'native-fixture',d,d+2,2,rate,q.approved_at,q.policy,q.total,'Test Guest','test@example.invalid','5551234567',repeat('a',64),repeat('b',64),'acct_fixture');
 if start_row.booking_id<>booking or (select count(*) from reservation)<>1 then raise exception 'Idempotency failure';end if;
 begin
  perform native_cabin_start(req2,'native-fixture',d,d+2,2,rate,q.approved_at,q.policy,q.total,'Other Guest','other@example.invalid','5551112222',repeat('c',64),repeat('d',64),'acct_fixture');
  raise exception 'Overlap accepted';
 exception when exclusion_violation then null;end;
 if not native_cabin_attach(req,'acct_fixture',sid) or native_cabin_attach(req,'acct_wrong','cs_test_other') then raise exception 'Account/session binding failed';end if;
 if exists(select from native_cabin_get(req,'acct_wrong')) then raise exception 'Cross account read';end if;
 if native_cabin_confirm(req,'acct_fixture',sid,pi,q.total-1,clock_timestamp())<>'review' then raise exception 'Amount mismatch accepted';end if;
 if native_cabin_confirm(req,'acct_fixture',sid,pi,q.total,clock_timestamp())<>'confirmed' then raise exception 'Payment did not confirm';end if;
 if native_cabin_confirm(req,'acct_fixture',sid,pi,q.total,clock_timestamp())<>'confirmed' then raise exception 'Replay did not resolve';end if;
 if (select count(*) from payment_snapshot)<>1 or (select count(*) from payment_reference)<>1 or (select count(*) from integration_event)<>1 then raise exception 'Duplicate payment';end if;
 if (select state from allocation where reservation_id=booking)<>'confirmed' then raise exception 'Allocation not confirmed';end if;
 -- Fresh adjacent date, then an external conflict arriving before payment.
 select * into q from native_cabin_quote('native-fixture',d+2,d+4,2);
 select * into start_row from native_cabin_start(req2,'native-fixture',d+2,d+4,2,rate,q.approved_at,q.policy,q.total,'Test Guest','test@example.invalid','5551234567',repeat('c',64),repeat('d',64),'acct_fixture');
 if (select count(*) from customer)<>1 then raise exception 'Exact canonical native contact not reused';end if;
 if not native_cabin_attach(req2,'acct_fixture','cs_test_fixture2') then raise exception 'Second session absent';end if;
 insert into lodge_busy values('native-fixture','Airbnb','fixture',d+2,d+4);
 if native_cabin_confirm(req2,'acct_fixture','cs_test_fixture2','pi_fixture2',q.total,clock_timestamp())<>'review' then raise exception 'External overlap confirmed';end if;
 if (select state from reservation where id=start_row.booking_id)<>'held' then raise exception 'Reviewed payment changed hold';end if;
 if exists(select from native_cabin_quote('native-fixture',d+4,d+6,2)) is false then raise exception 'Adjacent checkout incorrectly unavailable';end if;
 -- Unknown provider outcome remains protected after the guest deadline, even
 -- against generic hold expiry and a competing native booking.
 select * into q from native_cabin_quote('native-fixture',d+4,d+6,2);
 req2:=gen_random_uuid();
 select * into start_row from native_cabin_start(req2,'native-fixture',d+4,d+6,2,rate,q.approved_at,q.policy,q.total,'Test Guest','test@example.invalid','5551234567',repeat('e',64),repeat('f',64),'acct_fixture');
 if not native_cabin_attach(req2,'acct_fixture','cs_test_fixture3') then raise exception 'Third session not attached';end if;
 perform native_cabin_note(req2,'acct_fixture','cs_test_fixture3','expired');
 if (select state from reservation where id=start_row.booking_id)<>'held' then raise exception 'Premature release';end if;
 update native_cabin_checkout set expires_at=now()-interval '1 minute' where id=req2;
 if expire_hold(start_row.booking_id) or exists(select from native_cabin_quote('native-fixture',d+4,d+6,2)) then raise exception 'Unresolved checkout stopped protecting inventory';end if;
 perform native_cabin_note(req2,'acct_fixture','cs_test_fixture3','expired');
 if (select state from reservation where id=start_row.booking_id)<>'expired' or (select state from allocation where reservation_id=start_row.booking_id)<>'released' then raise exception 'Verified unpaid expiry did not release';end if;
 if not exists(select from native_cabin_quote('native-fixture',d+4,d+6,2)) then raise exception 'Released date still blocked';end if;
 -- Lost provider response: recovery attaches the exact session even after
 -- the checkout deadline, while the original canonical hold is still intact.
 req2:=gen_random_uuid();
 select * into start_row from native_cabin_start(req2,'native-fixture',d+4,d+6,2,rate,q.approved_at,q.policy,q.total,'Test Guest','test@example.invalid','5551234567',repeat('1',64),repeat('2',64),'acct_fixture');
 update native_cabin_checkout set expires_at=now()-interval '1 minute',created_at=now()-interval '36 minutes' where id=req2;
 if not exists(select from native_cabin_pending('acct_fixture') where id=req2) then raise exception 'Unattached checkout ignored';end if;
 if native_cabin_recover_attach(req2,'acct_wrong','cs_test_fixture4') or not native_cabin_recover_attach(req2,'acct_fixture','cs_test_fixture4') then raise exception 'Recovery identity binding failed';end if;
 if native_cabin_confirm(req2,'acct_fixture','cs_test_fixture4','pi_fixture4',q.total,clock_timestamp())<>'confirmed' then raise exception 'Late verified payment lost';end if;
 -- Verified refund/dispute does not release confirmed inventory or erase history.
 perform native_cabin_risk(req2,'acct_fixture','cs_test_fixture4','pi_fixture4',q.total-500,false,true,clock_timestamp());
 perform native_cabin_risk(req2,'acct_fixture','cs_test_fixture4','pi_fixture4',q.total-500,false,true,clock_timestamp());
 if (select state from native_cabin_checkout where id=req2)<>'review' or (select state from reservation where id=start_row.booking_id)<>'confirmed' or (select state from allocation where reservation_id=start_row.booking_id)<>'confirmed' then raise exception 'Payment risk released inventory';end if;
 if (select count(*) from payment_snapshot where reversed and net_paid_cents=q.total-500)<>1 then raise exception 'Refund evidence not idempotent';end if;
 -- No matching provider session is not proof of absence. Escalate, rather than
 -- releasing nights (human review can verify no payment before cancellation).
 select * into q from native_cabin_quote('native-fixture',d+6,d+8,2);
 req2:=gen_random_uuid();
 select * into start_row from native_cabin_start(req2,'native-fixture',d+6,d+8,2,rate,q.approved_at,q.policy,q.total,'Test Guest','test@example.invalid','5551234567',repeat('3',64),repeat('4',64),'acct_fixture');
 update native_cabin_checkout set expires_at=now()-interval '1 minute',created_at=now()-interval '36 minutes' where id=req2;
 perform native_cabin_unbound_check(req2,'acct_fixture');
 if (select state from native_cabin_checkout where id=req2)<>'review' or expire_hold(start_row.booking_id) or exists(select from native_cabin_quote('native-fixture',d+6,d+8,2)) then raise exception 'Unbound uncertainty not protected';end if;
 if has_function_privilege('anon','pms_private.native_cabin_recover_attach(uuid,text,text)','EXECUTE') or has_function_privilege('authenticated','pms_private.native_cabin_risk(uuid,text,text,text,bigint,boolean,boolean,timestamptz)','EXECUTE') then raise exception 'Unauthorized recovery grant';end if;
 update lodge_feeds set checked_at=now()-interval '46 minutes';
 if exists(select from native_cabin_quote('native-fixture',d+8,d+10,2)) then raise exception 'Stale calendar accepted';end if;
 if has_function_privilege('anon','pms_private.native_cabin_confirm(uuid,text,text,text,bigint,timestamptz)','EXECUTE') or has_table_privilege('horsehead_runtime','pms_private.native_cabin_rate_plan','INSERT') then raise exception 'Unauthorized grant';end if;
end $$;
rollback;
