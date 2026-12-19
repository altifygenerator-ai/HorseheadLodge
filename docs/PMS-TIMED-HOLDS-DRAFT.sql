-- Review-only; run after PMS-HOLD-TRANSACTIONS.sql in disposable tests.
begin;
create function pms_private.create_wedding_hold(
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
revoke all on function pms_private.create_wedding_hold(uuid,text[],timestamptz[],timestamptz[],timestamptz,bigint,boolean) from public;
commit;
