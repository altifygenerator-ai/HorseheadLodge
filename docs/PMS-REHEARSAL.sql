-- Staging only. Never activate inventory from the public listing manifest.
insert into pms_private.resource(id,name,kind,active,settings)
select id,name,kind,false,'{"verification":"pending"}'::jsonb from (values
 ('main-lodge','Main Lodge','lodging'),
 ('waterfall-cabin-1','Waterfall Cabin One','lodging'),
 ('waterfall-cabin-2','Waterfall Cabin Two','lodging'),
 ('waterfall-cabin-3','Waterfall Cabin Three','lodging'),
 ('glamping-cabin-1','Glamping Cabin One','lodging'),
 ('glamping-cabin-2','Glamping Cabin Two','lodging'),
 ('event-venue','Event venue','event')
) as seed(id,name,kind) on conflict(id) do nothing;

create table pms_private.rehearsal_block(
 batch uuid not null, resource_id text not null references pms_private.resource(id),
 arrival date not null, departure date not null,
 actor text not null,created_at timestamptz not null default now(),released_at timestamptz,
 primary key(batch,resource_id),
 check(departure>arrival and departure-arrival<=31),
 exclude using gist(resource_id with =, daterange(arrival,departure,'[)') with &&) where(released_at is null)
);
alter table pms_private.rehearsal_block enable row level security;
revoke all on pms_private.rehearsal_block from public,anon,authenticated,service_role,horsehead_runtime;
grant select,insert,update(released_at) on pms_private.rehearsal_block to horsehead_runtime;
create policy rehearsal_access on pms_private.rehearsal_block to horsehead_runtime using(true) with check(true);
