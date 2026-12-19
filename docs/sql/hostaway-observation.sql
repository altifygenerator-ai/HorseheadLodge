create table if not exists pms_private.hostaway_observation(
 snapshot text not null, observed_on date not null, reservation_id text not null, listing_id text not null, channel text not null,
 channel_reference text, arrival date not null, departure date not null, source_status text not null,
 currency text, payment_status text, paid numeric(14,2), remaining numeric(14,2), gross numeric(14,2), synced boolean,
 group_ref text, primary key(snapshot,reservation_id));
alter table pms_private.hostaway_observation enable row level security;
revoke all on pms_private.hostaway_observation from public,anon,authenticated;
grant select on pms_private.hostaway_observation to horsehead_runtime;
create policy horsehead_server_only on pms_private.hostaway_observation for select to horsehead_runtime using(true);