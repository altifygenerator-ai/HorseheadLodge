create table pms_private.desk_closure(
 id uuid primary key default gen_random_uuid(),batch uuid not null,resource_id text not null references pms_private.resource(id),
 reason text not null check(reason in ('Wedding package','Complimentary stay','Private event','Owner use','Maintenance','Property closure','Other')),
 detail text not null check(length(detail) between 1 and 120),
 arrival date not null,departure date, expires_at timestamptz, wedding uuid,actor text not null,created_at timestamptz not null default now(),released_at timestamptz,released_by text,
 unique(batch,resource_id),check(departure is null or departure>arrival),check(expires_at is null or departure is not null),check(reason<>'Wedding package' or wedding is not null));
alter table pms_private.desk_closure add constraint closure_wedding foreign key(wedding) references public.venue_event_windows(id);
create unique index desk_pause_once on pms_private.desk_closure(resource_id) where released_at is null and departure is null;
alter table pms_private.desk_closure enable row level security;
revoke all on pms_private.desk_closure from public,anon,authenticated;
grant select,insert,update(released_at,released_by) on pms_private.desk_closure to horsehead_runtime;
create policy controlled_closure on pms_private.desk_closure to horsehead_runtime using(true) with check(true);
create view pms_private.desk_closed with(security_barrier=true) as select * from pms_private.desk_closure where released_at is null and (expires_at is null or expires_at>now());
revoke all on pms_private.desk_closed from public,anon,authenticated;
grant select on pms_private.desk_closed to horsehead_runtime;
create function pms_private.validate_closure() returns trigger language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(7649861);
 if not exists(select from pms_private.resource where id=new.resource_id and not active and id<>'event-venue') then raise exception 'Preview inventory only'; end if;
 if new.wedding is not null and not exists(select from public.venue_event_windows where id=new.wedding and state in ('held','booked') and (state='booked' or expires_at>now())) then raise exception 'Verify event'; end if;
 if new.departure is not null and (
 exists(select from pms_private.allocation where resource_id=new.resource_id and state in ('held','confirmed','maintenance','external') and start_date<new.departure and end_date>new.arrival)
 or exists(select from pms_private.rehearsal_block where resource_id=new.resource_id and released_at is null and arrival<new.departure and departure>new.arrival)
 or exists(select from pms_private.lodge_busy where resource_id=new.resource_id and first_day<new.departure and last_day>new.arrival)
 or exists(select from pms_private.desk_closed where resource_id=new.resource_id and arrival<new.departure and (departure is null or departure>new.arrival))
 ) then raise exception 'Dates occupied' using errcode='23P01'; end if;
 return new;
end $$;
create trigger guard_closure before insert on pms_private.desk_closure for each row execute function pms_private.validate_closure();
