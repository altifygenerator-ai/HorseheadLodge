-- Review-only until fixture and hosted database tests pass. This is an additive
-- guard for existing native functions, not an inventory activation or cutover.
-- All feed writes, desk holds, and native confirmation use the same lock.
begin;
create function pms_private.supplemental_inventory_conflict(rid text, s timestamptz, e timestamptz)
returns boolean language sql stable set search_path=pg_catalog,pms_private as $$
  select exists(
    select 1 from pms_private.lodge_busy b where b.resource_id=rid
      and (b.first_day::timestamp at time zone 'America/Chicago')<e
      and (b.last_day::timestamp at time zone 'America/Chicago')>s
    union all select 1 from pms_private.desk_closed b where b.resource_id=rid
      and (b.arrival::timestamp at time zone 'America/Chicago')<e
      and (b.departure is null or (b.departure::timestamp at time zone 'America/Chicago')>s)
    union all select 1 from pms_private.rehearsal_block b where b.resource_id=rid and b.released_at is null
      and (b.arrival::timestamp at time zone 'America/Chicago')<e
      and (b.departure::timestamp at time zone 'America/Chicago')>s
    union all select 1 from pms_private.lodge_feeds f where f.resource_id=rid and f.url is not null
      and (f.problem or f.checked_at is null or f.checked_at<now()-interval '45 minutes')
    union all select 1 from pms_private.lodge_agenda a where rid='event-venue'
      and a.starts_at<e and a.ends_at>s
    union all select 1 from public.venue_event_windows w
      where (rid='event-venue' or rid=any(w.resources))
      and (w.state in ('booked','closed') or (w.state='held' and w.expires_at>now()))
      and w.starts_at<e and w.ends_at>s
  );
$$;
revoke all on function pms_private.supplemental_inventory_conflict(text,timestamptz,timestamptz) from public;
grant execute on function pms_private.supplemental_inventory_conflict(text,timestamptz,timestamptz) to horsehead_runtime;
create or replace function pms_private.create_hold(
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

  perform pg_advisory_xact_lock(7649861);
  for locked_resource in select id from resource where id = any(resources) and active
    and (booking_kind = 'wedding' or kind = 'lodging') order by id for update
  loop locked_count := locked_count + 1; end loop;
  if locked_count <> cardinality(resources) then raise exception 'Invalid inventory'; end if;
  if booking_kind = 'wedding' and not exists
    (select 1 from resource where id = any(resources) and kind = 'event')
  then raise exception 'Event space required'; end if;

  if exists(select 1 from unnest(resources) as x(rid)
    where pms_private.supplemental_inventory_conflict(x.rid,
      arrival::timestamp at time zone 'America/Chicago',
      departure::timestamp at time zone 'America/Chicago'))
  then raise exception 'Supplemental inventory conflict' using errcode='23P01'; end if;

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
create or replace function pms_private.create_wedding_hold(
  guest uuid, resource_ids text[], starts_at timestamptz[], ends_at timestamptz[],
  expires_at timestamptz, threshold_cents bigint, requires_contract boolean
) returns uuid language plpgsql set search_path=pg_catalog,pms_private as $$
declare target uuid; row_count integer:=0; locked text; expired_id uuid;
begin
  if guest is null or coalesce(cardinality(resource_ids),0) not between 1 and 64
    or cardinality(starts_at) is distinct from cardinality(resource_ids)
    or cardinality(ends_at) is distinct from cardinality(resource_ids)
    or array_ndims(resource_ids) is distinct from 1 or array_ndims(starts_at) is distinct from 1
    or array_ndims(ends_at) is distinct from 1
    or expires_at is null or not isfinite(expires_at) or expires_at<=clock_timestamp()
    or threshold_cents is null or threshold_cents<=0 or requires_contract is null
    or exists(select 1 from unnest(resource_ids,starts_at,ends_at) as x(r,s,e)
        where r is null or s is null or e is null or not isfinite(s) or not isfinite(e) or s>=e)
  then raise exception 'Invalid wedding allocation request' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(7649861);
  for locked in select id from resource where id=any(resource_ids) and active order by id for update
  loop row_count:=row_count+1; end loop;
  if row_count<>cardinality(resource_ids) or not exists(
      select 1 from resource where id=any(resource_ids) and kind='event')
  then raise exception 'Invalid wedding resources' using errcode='22023'; end if;
  if exists(select 1 from unnest(resource_ids,starts_at,ends_at) as x(r,s,e)
    join resource on id=r where kind='lodging' and
      ((s at time zone 'America/Chicago')::time<>time '00:00'
       or (e at time zone 'America/Chicago')::time<>time '00:00'))
  then raise exception 'Lodging requires property-local whole dates' using errcode='22023'; end if;
  if exists(select 1 from unnest(resource_ids,starts_at,ends_at) as x(rid,s,e)
      where pms_private.supplemental_inventory_conflict(x.rid,x.s,x.e))
  then raise exception 'Supplemental inventory conflict' using errcode='23P01'; end if;
  for expired_id in select distinct r.id from reservation r join allocation a on a.reservation_id=r.id
    join unnest(resource_ids,starts_at,ends_at) as x(rid,s,e) on x.rid=a.resource_id
    where r.state='held' and r.hold_expires_at<=clock_timestamp()
      and a.occupied_window && tstzrange(x.s,x.e,'[)') order by r.id
  loop perform expire_hold(expired_id); end loop;
  if expires_at<=clock_timestamp() then raise exception 'Hold expired'; end if;
  insert into reservation(customer_id,kind,state,source,required_cents,hold_expires_at,contract_required)
    values(guest,'wedding','held','direct',threshold_cents,expires_at,requires_contract)
    returning id into target;
  insert into allocation(reservation_id,resource_id,start_date,end_date,occupied_from,occupied_until,state)
    select target,x.r,(x.s at time zone 'America/Chicago')::date,
      (x.e at time zone 'America/Chicago')::date+
        case when (x.e at time zone 'America/Chicago')::time=time '00:00' then 0 else 1 end,
      case when resource.kind='event' then x.s end,
      case when resource.kind='event' then x.e end,'held'
    from unnest(resource_ids,starts_at,ends_at) as x(r,s,e) join resource on resource.id=x.r;
  return target;
end;
$$;
create or replace function pms_private.apply_payment(event_key uuid) returns text
language plpgsql set search_path = pg_catalog, pms_private as $$
declare
  evt integration_event;
  snap payment_snapshot;
  ref payment_reference;
  booking reservation;
  outcome text;
begin
  perform pg_advisory_xact_lock(7649861);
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
  elsif exists(select 1 from allocation a where a.reservation_id=booking.id
    and pms_private.supplemental_inventory_conflict(a.resource_id,lower(a.occupied_window),upper(a.occupied_window)))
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

commit;
