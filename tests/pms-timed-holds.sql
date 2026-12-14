begin;
set local search_path=pms_private,public;
do $$
declare guest uuid; wedding uuid; adjacent uuid; booking uuid; ref uuid; older uuid; newer uuid; stale uuid; fresh uuid;
begin
  insert into customer(name) values('Timed fixture') returning id into guest;
  insert into resource(id,name,kind,active) values
    ('hall','Hall','event',true),('deck','Deck','event',true),('cabin','Cabin','lodging',true);
  wedding:=create_wedding_hold(guest,array['hall','cabin'],
    array['2031-03-09 08:00-05'::timestamptz,'2031-03-09 00:00-06'::timestamptz],
    array['2031-03-09 12:00-05'::timestamptz,'2031-03-10 00:00-05'::timestamptz],
    now()+interval '1 hour',100,true);
  if (select extract(epoch from upper(occupied_window)-lower(occupied_window))/3600
      from allocation where reservation_id=wedding and resource_id='cabin')<>23
  then raise exception 'DST local-night range incorrect'; end if;
  adjacent:=create_wedding_hold(guest,array['hall'],
    array['2031-03-09 12:00-05'::timestamptz],array['2031-03-09 15:00-05'::timestamptz],
    now()+interval '1 hour',100,true);
  begin
    perform create_wedding_hold(guest,array['hall','deck'],
      array['2031-03-09 11:00-05'::timestamptz,'2031-03-09 11:00-05'::timestamptz],
      array['2031-03-09 13:00-05'::timestamptz,'2031-03-09 13:00-05'::timestamptz],
      now()+interval '1 hour',100,true);
    raise exception 'Expected timed overlap rejection';
  exception when exclusion_violation then null; end;
  if exists(select 1 from allocation where resource_id='deck') then raise exception 'Partial event allocation'; end if;
  begin
    perform create_hold('cabin',guest,array['cabin'],'2031-03-09','2031-03-10',now()+interval '1 hour',100,false);
    raise exception 'Expected wedding cabin conflict';
  exception when exclusion_violation then null; end;
  begin
    perform create_wedding_hold(guest,array['deck','cabin'],
      array['2031-03-10 08:00-05'::timestamptz,'2031-03-10 08:00-05'::timestamptz],
      array['2031-03-10 09:00-05'::timestamptz,'2031-03-10 09:00-05'::timestamptz],
      now()+interval '1 hour',100,true);
    raise exception 'Expected invalid lodging interval';
  exception when invalid_parameter_value then null; end;
  booking:=create_hold('cabin',guest,array['cabin'],'2031-03-10','2031-03-11',now()+interval '1 hour',100,false);
  begin
    perform create_wedding_hold(guest,array['deck','cabin'],
      array['2031-03-10 08:00-05'::timestamptz,'2031-03-10 00:00-05'::timestamptz],
      array['2031-03-10 09:00-05'::timestamptz,'2031-03-11 00:00-05'::timestamptz],
      now()+interval '1 hour',100,true);
    raise exception 'Expected cabin-first collision';
  exception when exclusion_violation then null; end;
  update reservation set hold_expires_at=now()-interval '1 second' where id=wedding;
  perform create_wedding_hold(guest,array['hall'],
    array['2031-03-09 08:00-05'::timestamptz],array['2031-03-09 09:00-05'::timestamptz],
    now()+interval '1 hour',100,true);
  if (select count(*) from allocation where reservation_id=wedding and state='released')<>2
  then raise exception 'Timed expiry failed to release all resources'; end if;

  insert into payment_reference(reservation_id,provider,provider_account_id,reference)
    values(booking,'stripe','test','pi_fixture') returning id into ref;
  insert into integration_event(provider,account_id,event_id) values('stripe','test','older') returning id into older;
  insert into integration_event(provider,account_id,event_id) values('stripe','test','newer') returning id into newer;
  insert into payment_snapshot(payment_reference_id,integration_event_id,net_paid_cents,currency,verified_at,reversed)
  values(ref,older,100,'USD',now()-interval '2 seconds',false),(ref,newer,0,'USD',now()-interval '1 second',true);
  if apply_payment(newer)<>'review' or apply_payment(older)<>'review' then raise exception 'Stale payment accepted'; end if;
  if (select state from reservation where id=booking)<>'held' then raise exception 'Reversed reservation confirmed'; end if;
  insert into integration_event(provider,account_id,event_id) values('stripe','test','stale') returning id into stale;
  insert into payment_snapshot(payment_reference_id,integration_event_id,net_paid_cents,currency,verified_at)
    values(ref,stale,100,'USD',now()-interval '10 minutes');
  if apply_payment(stale)<>'review' then raise exception 'Outdated snapshot accepted'; end if;
  insert into integration_event(provider,account_id,event_id) values('stripe','test','fresh') returning id into fresh;
  insert into payment_snapshot(payment_reference_id,integration_event_id,net_paid_cents,currency,verified_at)
    values(ref,fresh,100,'USD',clock_timestamp());
  -- Execute the state-changing function before querying the updated row. SQL
  -- may evaluate an uncorrelated subquery before the other side of OR.
  if apply_payment(fresh)<>'processed' then raise exception 'Fresh verified payment rejected'; end if;
  if (select state from reservation where id=booking)<>'confirmed' then raise exception 'Fresh verified payment did not confirm'; end if;
end $$;
rollback;
