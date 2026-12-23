-- All test rows are disposable and rolled back; no provider interaction.
begin;
set local search_path=pms_private,public;
do $$
declare guest uuid; held uuid; ref uuid; evt uuid; hits int;
begin
 insert into customer(name) values('Synthetic inventory test') returning id into guest;
 insert into resource(id,name,kind,active) values('event-venue','Venue','event',true),('guard-cabin','Cabin','lodging',true);
 insert into lodge_busy values('guard-cabin','Hostaway','fixture','2032-06-01','2032-06-03');
 begin
   perform create_hold('cabin',guest,array['guard-cabin'],'2032-06-02','2032-06-03',now()+interval '1 hour',100,false);
   raise exception 'Expected external calendar conflict';
 exception when exclusion_violation then null; end;
 if exists(select from reservation) then raise exception 'Partial booking on conflict'; end if;
 held:=create_hold('cabin',guest,array['guard-cabin'],'2032-06-03','2032-06-04',now()+interval '1 hour',100,false);
 -- A provider may change after the hold. Confirmation must review instead of allowing double booking.
 insert into lodge_busy values('guard-cabin','Airbnb','new','2032-06-03','2032-06-05');
 insert into payment_reference(reservation_id,provider,provider_account_id,reference) values(held,'stripe','fixture','pi_fixture') returning id into ref;
 insert into integration_event(provider,account_id,event_id) values('stripe','fixture','fixture') returning id into evt;
 insert into payment_snapshot(payment_reference_id,integration_event_id,net_paid_cents,currency,verified_at) values(ref,evt,100,'USD',clock_timestamp());
 if apply_payment(evt)<>'review' then raise exception 'Late provider conflict accepted'; end if;
 if (select state from reservation where id=held)<>'held' then raise exception 'Late conflict changed reservation'; end if;
 if exists(select from allocation where reservation_id=held and state<>'held') then raise exception 'Late conflict changed allocation'; end if;
 if apply_payment(evt)<>'review' or (select attempts from integration_event where id=evt)<>1 then raise exception 'Payment review replay not idempotent'; end if;
 insert into desk_closed values('guard-cabin','2032-06-10',null);
 begin
   perform create_hold('cabin',guest,array['guard-cabin'],'2032-07-01','2032-07-02',now()+interval '1 hour',100,false);
   raise exception 'Expected open-ended closure rejection';
 exception when exclusion_violation then null; end;
 delete from desk_closed;
 insert into rehearsal_block values('guard-cabin','2032-06-11','2032-06-12',null);
 begin
   perform create_wedding_hold(guest,array['event-venue','guard-cabin'],
     array['2032-06-11 09:00-05'::timestamptz,'2032-06-11 00:00-05'::timestamptz],
     array['2032-06-11 10:00-05'::timestamptz,'2032-06-12 00:00-05'::timestamptz],
     now()+interval '1 hour',100,false);
   raise exception 'Expected wedding cabin rehearsal conflict';
 exception when exclusion_violation then null; end;
 update rehearsal_block set released_at=now();
 insert into lodge_feeds values('guard-cabin','Airbnb','https://example.invalid',now()-interval '46 minutes',false);
 begin
   perform create_hold('cabin',guest,array['guard-cabin'],'2032-06-13','2032-06-14',now()+interval '1 hour',100,false);
   raise exception 'Expected stale feed conflict';
 exception when exclusion_violation then null; end;
 update lodge_feeds set checked_at=now();
 insert into lodge_agenda values('2032-06-15 10:00-05','2032-06-15 12:00-05');
 begin
   perform create_wedding_hold(guest,array['event-venue'],
     array['2032-06-15 11:00-05'::timestamptz],array['2032-06-15 12:00-05'::timestamptz],now()+interval '1 hour',100,false);
   raise exception 'Expected Outlook calendar conflict';
 exception when exclusion_violation then null; end;
 perform create_wedding_hold(guest,array['event-venue'],
     array['2032-06-15 12:00-05'::timestamptz],array['2032-06-15 13:00-05'::timestamptz],now()+interval '1 hour',100,false);
 insert into venue_event_windows values(array['guard-cabin'],'booked','2032-06-16 12:00-05','2032-06-17 10:00-05',null);
 begin
   perform create_hold('cabin',guest,array['guard-cabin'],'2032-06-16','2032-06-17',now()+interval '1 hour',100,false);
   raise exception 'Expected wedding closure conflict';
 exception when exclusion_violation then null; end;
 perform create_hold('cabin',guest,array['guard-cabin'],'2032-06-18','2032-06-19',now()+interval '1 hour',100,false);
end $$;
rollback;
