create view pms_private.requestable_events with(security_barrier=true) as
select w.id, w.price_cents, w.starts_at,w.ends_at
from public.venue_event_windows w
where w.state='open' and w.public_listing and w.starts_at>now() and w.price_cents>0 and w.lead_id is null
and not exists(select from public.venue_event_windows b where b.state in ('held','closed','booked') and (b.state<>'held' or b.expires_at>now()) and b.starts_at<w.ends_at and b.ends_at>w.starts_at)
and not exists(select from pms_private.rehearsal_block b where b.released_at is null and (b.arrival::timestamp at time zone 'America/Chicago')<w.ends_at and (b.departure::timestamp at time zone 'America/Chicago')>w.starts_at)
and not exists(select from pms_private.allocation b where b.state in ('confirmed','external','held','maintenance') and (b.start_date::timestamp at time zone 'America/Chicago')<w.ends_at and (b.end_date::timestamp at time zone 'America/Chicago')>w.starts_at and (b.resource_id='event-venue' or (case b.resource_id when 'main-lodge' then 'lodge' when 'glamping-cabin-1' then 'glamping-1' when 'glamping-cabin-2' then 'glamping-2' when 'waterfall-cabin-1' then 'waterfall-1' when 'waterfall-cabin-2' then 'waterfall-2' when 'waterfall-cabin-3' then 'waterfall-3' else b.resource_id end)=any(w.resources)))
and not exists(select from pms_private.desk_closed b where (b.arrival::timestamp at time zone 'America/Chicago')<w.ends_at and (b.departure is null or (b.departure::timestamp at time zone 'America/Chicago')>w.starts_at))
and not exists(select from pms_private.lodge_busy b where (b.first_day::timestamp at time zone 'America/Chicago')<w.ends_at and (b.last_day::timestamp at time zone 'America/Chicago')>w.starts_at);
revoke all on pms_private.requestable_events from public,anon,authenticated;
grant select on pms_private.requestable_events to horsehead_runtime;
