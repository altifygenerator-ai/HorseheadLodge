begin;
create table if not exists pms_private.tour_contact_details(tour_id uuid primary key references public.venue_tours(id) on delete cascade,phone text check(length(phone)<=40),notes text check(length(notes)<=1000));
revoke all on pms_private.tour_contact_details from public,anon,authenticated;
grant select,insert on pms_private.tour_contact_details to horsehead_runtime;
create or replace view pms_private.lodge_agenda with(security_barrier=true) as
 SELECT t.starts_at,
    t.ends_at,
    t.name,
    t.source_raw AS origin,
        CASE
            WHEN (EXISTS ( SELECT
               FROM pms_private.outlook_window w
              WHERE w.state = 'busy'::text AND w.tour_key = t.legacy_key AND w.starts_at = t.starts_at AND w.ends_at = t.ends_at)) THEN 'Outlook matched'::text
            ELSE 'Check Outlook'::text
        END AS note
   FROM venue_legacy_tours t
  WHERE (t.status <> ALL (ARRAY['canceled'::text, 'cancelled'::text, 'no_show'::text])) AND t.live_tour_id IS NULL
UNION ALL
 SELECT w.starts_at,
    w.ends_at,
    NULL::text AS name,
    'Outlook'::text AS origin,
    'Unlinked busy time'::text AS note
   FROM pms_private.outlook_window w
  WHERE w.state = 'busy'::text AND NOT (EXISTS ( SELECT
           FROM venue_legacy_tours t
          WHERE t.legacy_key = w.tour_key AND t.starts_at = w.starts_at AND t.ends_at = w.ends_at AND (t.status <> ALL (ARRAY['canceled'::text, 'cancelled'::text, 'no_show'::text]))))
UNION ALL
 SELECT t.starts_at,
    t.ends_at,
    COALESCE(l.name, l.email) AS name,
    'Lodge desk'::text AS origin,
    t.status AS note
   FROM venue_tours t
     JOIN venue_leads l ON t.lead_id = l.id
  WHERE t.status = ANY (ARRAY['scheduled'::text, 'confirmed'::text]);
revoke all on pms_private.lodge_agenda from public,anon,authenticated;
grant select on pms_private.lodge_agenda to horsehead_runtime;
commit;
