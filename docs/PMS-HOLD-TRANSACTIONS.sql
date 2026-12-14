-- Apply after PMS-SCHEMA-DRAFT.sql in an isolated test database.
begin;
create function pms_private.expire_hold(target uuid) returns boolean
language plpgsql set search_path = pg_catalog, pms_private as $$
begin
  update reservation set state = 'expired'
    where id = target and state = 'held' and hold_expires_at <= clock_timestamp();
  if not found then return false; end if;
  update allocation set state = 'released' where reservation_id = target and state = 'held';
  return true;
end;
$$;

-- Resource locks are acquired in a consistent order. The exclusion constraint
-- also arbitrates conflicts with external and maintenance allocations.
create function pms_private.create_hold(
  booking_kind text, customer uuid, resources text[], arrival date, departure date,
  expires_at timestamptz, threshold_cents bigint, requires_contract boolean
) returns uuid language plpgsql set search_path = pg_catalog, pms_private as $$
declare
  target uuid;
  locked_resource text;
  locked_count integer := 0;
  expired_id uuid;
begin
  if booking_kind is null or booking_kind not in ('cabin','wedding')
    or customer is null or cardinality(resources) is null or cardinality(resources) = 0
    or arrival is null or departure is null or arrival >= departure
    or not isfinite(arrival) or not isfinite(departure)
    or expires_at is null or not isfinite(expires_at)
    or threshold_cents is null or threshold_cents <= 0 or requires_contract is null
    or (booking_kind = 'cabin' and cardinality(resources) <> 1)
  then raise exception 'Invalid hold request'; end if;

  for locked_resource in select id from resource where id = any(resources) and active
    and (booking_kind = 'wedding' or kind = 'lodging') order by id for update
  loop locked_count := locked_count + 1; end loop;
  if locked_count <> cardinality(resources) then raise exception 'Invalid inventory'; end if;
  if booking_kind = 'wedding' and not exists
    (select 1 from resource where id = any(resources) and kind = 'event')
  then raise exception 'Event space required'; end if;

  for expired_id in select distinct r.id from reservation r join allocation a on a.reservation_id=r.id
    where r.state='held' and r.hold_expires_at <= clock_timestamp()
      and a.resource_id=any(resources) and a.start_date < departure and arrival < a.end_date
    order by r.id
  loop perform expire_hold(expired_id); end loop;
  if expires_at <= clock_timestamp() then raise exception 'Hold expired'; end if;

  insert into reservation(customer_id,kind,state,source,required_cents,hold_expires_at,contract_required)
    values(customer,booking_kind,'held','direct',threshold_cents,expires_at,requires_contract)
    returning id into target;
  insert into allocation(reservation_id,resource_id,start_date,end_date,state)
    select target,id,arrival,departure,'held' from unnest(resources) as chosen(id);
  return target;
end;
$$;
revoke all on function pms_private.expire_hold(uuid) from public;
revoke all on function pms_private.create_hold(text,uuid,text[],date,date,timestamptz,bigint,boolean) from public;

-- Called only by the trusted ingestion worker after authenticating the provider
-- and refetching the canonical balance. Never accept snapshots from a browser.
create function pms_private.apply_payment(event_key uuid) returns text
language plpgsql set search_path = pg_catalog, pms_private as $$
declare
  evt integration_event;
  snap payment_snapshot;
  ref payment_reference;
  booking reservation;
  outcome text;
begin
  select * into strict evt from integration_event where id=event_key for update;
  if evt.status in ('processed','review') then return evt.status; end if;
  select * into strict snap from payment_snapshot where integration_event_id=evt.id;
  select * into strict ref from payment_reference where id=snap.payment_reference_id for update;
  select * into strict booking from reservation where id=ref.reservation_id for update;
  perform id from allocation where reservation_id=booking.id order by id for update;
  if evt.provider <> ref.provider or evt.account_id <> ref.provider_account_id
    or (booking.kind,ref.provider) not in (('wedding','quickbooks'),('cabin','stripe'))
    or booking.currency !~ '^[A-Z]{3}$' or snap.currency <> booking.currency
    or booking.required_cents is null or snap.disputed or snap.reversed
    or snap.verified_at > clock_timestamp()
    or snap.verified_at < clock_timestamp() - interval '5 minutes'
    or exists (
      select 1 from payment_snapshot newer join integration_event ne on ne.id=newer.integration_event_id
      where newer.payment_reference_id=ref.id and newer.id<>snap.id
        and ne.provider=ref.provider and ne.account_id=ref.provider_account_id
        and newer.verified_at >= snap.verified_at
    ) then outcome := 'review';
  elsif booking.state='confirmed' then
    outcome := case when snap.net_paid_cents >= booking.required_cents then 'processed' else 'review' end;
  elsif booking.state <> 'held' or booking.hold_expires_at <= clock_timestamp()
    or not exists (select 1 from allocation where reservation_id=booking.id)
    or exists (select 1 from allocation where reservation_id=booking.id and state <> 'held')
    then outcome := 'review';
  elsif snap.net_paid_cents < booking.required_cents then outcome := 'processed';
  elsif booking.contract_required and
    (booking.contract_accepted_at is null or booking.contract_accepted_at > clock_timestamp()) then
    -- Keep visible to staff. A later signature needs a fresh verified reconciliation.
    outcome := 'review';
  else
    update reservation set state='confirmed' where id=booking.id and hold_expires_at > clock_timestamp();
    if found then
      update allocation set state='confirmed' where reservation_id=booking.id;
      outcome := 'processed';
    else outcome := 'review'; end if;
  end if;
  update integration_event set status=outcome, attempts=attempts+1 where id=evt.id;
  insert into audit_event(actor_id,action,entity_type,entity_id,detail)
    values ('payment-worker','apply_payment','reservation',booking.id::text,
      jsonb_build_object('event',evt.id,'outcome',outcome));
  return outcome;
end;
$$;
revoke all on function pms_private.apply_payment(uuid) from public;
commit;
