create or replace view pms_private.tour_contact_review with (security_invoker=true) as
select t.legacy_key tour_key,t.starts_at,t.ends_at,t.status,
 case when c.n=1 and (c.phone_ok or c.relay) then c.candidate end candidate_lead,
 case when c.relay then 'relay address - verify identity' when c.n=0 then 'no direct email match' when c.n>1 then 'ambiguous email' when c.phone_ok then 'email and phone agree' else 'verify phone' end evidence,
 b.matches,b.conflicts
from public.venue_legacy_tours t
cross join lateral (
 select bool_or(l.email_is_marketplace_relay) relay,count(*) n,min(l.legacy_key) candidate,
 bool_and(regexp_replace(l.phone_raw,'\D','','g') ~ '^1?[0-9]{10}$' and regexp_replace(t.phone_raw,'\D','','g') ~ '^1?[0-9]{10}$' and right(regexp_replace(l.phone_raw,'\D','','g'),10)=right(regexp_replace(t.phone_raw,'\D','','g'),10)) phone_ok
 from public.venue_legacy_leads l where lower(trim(l.email))=lower(trim(t.email)) and trim(t.email) like '%_@_%'
) c
cross join lateral (
 select count(*) filter(where w.tour_key=t.legacy_key and w.starts_at=t.starts_at and w.ends_at=t.ends_at) matches,
 count(*) filter(where w.tour_key is distinct from t.legacy_key) conflicts
 from pms_private.outlook_window w where w.state='busy' and w.starts_at<t.ends_at and t.starts_at<w.ends_at
) b;
create or replace view pms_private.stay_allocation_review with (security_invoker=true) as
with stays as (select * from pms_private.hostaway_observation where source_status in ('new','modified'))
select a.snapshot,a.reservation_id,a.channel,a.listing_id,a.arrival,a.departure,a.gross,a.paid,a.remaining,
 a.gross=a.paid+a.remaining amounts_balance,
 (select count(*) from stays b where b.snapshot=a.snapshot and b.group_ref=a.group_ref and b.arrival=a.arrival and b.departure=a.departure) group_size,
 exists(select 1 from stays b where b.snapshot=a.snapshot and b.reservation_id<>a.reservation_id and b.listing_id=a.listing_id and b.arrival<a.departure and b.departure>a.arrival) collision
from stays a;
revoke all on pms_private.tour_contact_review,pms_private.stay_allocation_review from public,anon,authenticated;