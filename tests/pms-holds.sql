-- Synthetic fixtures only. Roll back every row.
begin;
set local search_path=pms_private, public;
do $$
declare guest uuid; held uuid; adjacent uuid; ref uuid; evt uuid;
begin
  insert into customer(name) values ('Test') returning id into guest;
  insert into resource(id,name,kind,active) values ('e','Hall','event',true),('c','Cabin','lodging',true);
  held := create_hold('wedding',guest,array['e','c'],'2031-03-08','2031-03-10',now()+interval '1 hour',100,true);
  begin
    perform create_hold('cabin',guest,array['c'],'2031-03-09','2031-03-10',now()+interval '1 hour',100,false);
    raise exception 'Expected inventory conflict';
  exception when exclusion_violation then null; end;
  if (select count(*) from reservation) <> 1 then raise exception 'Partial hold persisted'; end if;
  adjacent := create_hold('cabin',guest,array['c'],'2031-03-10','2031-03-11',now()+interval '1 hour',100,false);
  if expire_hold(adjacent) then raise exception 'Released a valid hold'; end if;
  update reservation set hold_expires_at=now()-interval '1 second' where id=held;
  perform create_hold('cabin',guest,array['c'],'2031-03-09','2031-03-10',now()+interval '1 hour',100,false);
  if (select count(*) from allocation where reservation_id=held and state='released') <> 2
    or (select state from reservation where id=held) <> 'expired'
  then raise exception 'Expiry incomplete'; end if;
  insert into payment_reference(reservation_id,provider,provider_account_id,reference)
    values(adjacent,'stripe','test-account','test-payment') returning id into ref;
  insert into integration_event(provider,account_id,event_id)
    values('stripe','test-account','test-event') returning id into evt;
  insert into payment_snapshot(payment_reference_id,integration_event_id,net_paid_cents,currency,verified_at)
    values(ref,evt,100,'USD',now());
  if apply_payment(evt) <> 'processed' then raise exception 'Payment did not qualify'; end if;
  if apply_payment(evt) <> 'processed' or (select attempts from integration_event where id=evt) <> 1
    or (select state from reservation where id=adjacent) <> 'confirmed'
    or exists (select 1 from allocation where reservation_id=adjacent and state <> 'confirmed')
  then raise exception 'Payment replay or inventory failure'; end if;
end;
$$;
rollback;
