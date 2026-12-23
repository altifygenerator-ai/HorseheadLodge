-- Permit the same restricted staff closure workflow on inactive or active lodging.
-- Existing native hold/payment guards and the original trigger remain in place.
begin;
create or replace function pms_private.validate_closure() returns trigger language plpgsql set search_path='' as $$
declare event_expiry timestamptz;
begin
 perform pg_advisory_xact_lock(7649861);
 if not exists(select from pms_private.resource where id=new.resource_id and kind='lodging' and id<>'event-venue') then raise exception 'Invalid lodging inventory'; end if;
 if new.wedding is not null then
  select case when state='held' then expires_at end into event_expiry from public.venue_event_windows where id=new.wedding and state in ('held','booked') and (state='booked' or expires_at>now());
  if not found then raise exception 'Verify event'; end if;
  if event_expiry is not null then
   if new.departure is null then raise exception 'Linked venue hold requires dated restriction'; end if;
   new.expires_at=least(new.expires_at,event_expiry);
  end if;
 end if;
 if new.departure is not null and (
 exists(select from pms_private.allocation where resource_id=new.resource_id and state in ('held','confirmed','maintenance','external') and start_date<new.departure and end_date>new.arrival)
 or exists(select from pms_private.rehearsal_block where resource_id=new.resource_id and released_at is null and arrival<new.departure and departure>new.arrival)
 or exists(select from pms_private.lodge_busy where resource_id=new.resource_id and first_day<new.departure and last_day>new.arrival)
 or exists(select from pms_private.desk_closed where resource_id=new.resource_id and arrival<new.departure and (departure is null or departure>new.arrival))
 ) then raise exception 'Dates occupied' using errcode='23P01'; end if;
 return new;
end $$;
commit;
