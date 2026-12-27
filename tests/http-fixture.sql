-- Disposable HTTP fixture only. Empty interface-compatible historical data
-- sources, actual allocation/rehearsal/calendar logic. Never apply to live.
do $$begin if current_database() <> 'horsehead_http_fixture' then raise exception 'HTTP fixture database required'; end if; end$$;
create table if not exists pms_private.preview_invite(email text primary key,digest text,expires_at timestamptz,activated_at timestamptz);
insert into public.venue_staff_users(email,name,role,password_hash,enabled) values('olivia@horseheadlakelodge.com','Fixture employee','manager','disabled',true) on conflict do nothing;
insert into pms_private.preview_invite(email,digest,expires_at,activated_at) values('olivia@horseheadlakelodge.com','fixture',now()+interval '1 day',now()) on conflict do nothing;
create table if not exists pms_private.tour_contact_details(tour_id uuid primary key,phone text,notes text);
alter table pms_private.rehearsal_block add column if not exists party text;
create table pms_private.desk_closure(id uuid primary key default gen_random_uuid(),batch uuid not null,resource_id text not null,reason text not null,detail text,arrival date not null,departure date,expires_at timestamptz,wedding uuid,actor text,created_at timestamptz default now(),released_at timestamptz,released_by text);
create table pms_private.lodge_busy(resource_id text not null,provider text not null,uid text not null,first_day date not null,last_day date not null,primary key(resource_id,provider,uid));
create table pms_private.desk_events(starts_at timestamptz,ends_at timestamptz,label text);
create table pms_private.lodge_alerts(reservation_id text,reason text,observed_on date,name text,arrival text,departure text);
create table pms_private.desk_stays(reservation_id text,listing_id text,arrival text,departure text,source_status text,channel text,paid text,remaining text,invoice text);
create table pms_private.lodge_stay_guest(stay_id text,guest text);
create table pms_private.desk_correspondence(mid text primary key,thread text not null,subject text,side text,body text,stamp timestamptz not null);
create table pms_private.desk_drafts(id uuid primary key default gen_random_uuid(),author text not null,customer text not null,email text not null,description text not null,service_day date,due date,amount numeric,created_at timestamptz default now());
create table pms_private.invoice_queue(draft uuid primary key,state text,matched_name text,invoice_id text,number text);
create table pms_private.lodge_live_register(doc text,issued text,due text,total numeric,open_balance numeric,currency text,customer text,venue_line boolean,future_stay boolean,overdue boolean,observed text,txn text);
create table pms_private.books_review(kind text,dt date,amount numeric,display text,ref text,receipt text,docs text,reason text);
create table pms_private.books_run_status(last_sync timestamptz,verified boolean);
create table pms_private.qbo_owner_summary(invoices bigint,tied bigint,outstanding numeric,deposits numeric,applied numeric,payments bigint,unallocated bigint,unapplied numeric,refunds bigint,refund_total numeric,tested timestamptz,changes jsonb);
create table pms_private.qbo_live_checks(checked_at timestamptz,actor text,outcome text,matched integer,differences integer);
create view pms_private.desk_units as select row_number() over(order by id)::integer u,id resource_id,name from pms_private.resource;
create view pms_private.desk_closed as  SELECT id,
    batch,
    resource_id,
    reason,
    detail,
    arrival,
    departure,
    expires_at,
    wedding,
    actor,
    created_at,
    released_at,
    released_by
   FROM pms_private.desk_closure
  WHERE released_at IS NULL AND (expires_at IS NULL OR expires_at > now());
create view pms_private.desk_migrated as  SELECT a.id,
    a.resource_id,
    a.start_date AS first_day,
    a.end_date AS last_day,
        CASE
            WHEN r.source = 'hostaway'::text THEN 'Stay #'::text || r.external_id
            ELSE 'Blocked'::text
        END AS label
   FROM pms_private.allocation a
     JOIN pms_private.reservation r ON r.id = a.reservation_id
  WHERE r.source_account = 'horsehead-dec18'::text AND (r.source = ANY (ARRAY['hostaway'::text, 'hostaway_block'::text])) AND a.state = 'external'::text;
create view pms_private.lodge_agenda as  SELECT t.starts_at,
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

create function pms_private.desk_period(_start date,_finish date) returns table(units json,entries json,imported json,events json) language sql stable set search_path to pg_catalog,public as $$
select coalesce((select json_agg(v) from (select id,name,active from pms_private.resource order by id) v),'[]'::json),
coalesce((select json_agg(v) from (select resource_id,arrival::text first_day,departure::text last_day,'Test' status,batch,actor from pms_private.rehearsal_block where released_at is null and arrival<_finish and departure>_start
union all select resource_id,start_date::text,end_date::text,state,null,null from pms_private.allocation aa where not exists(select from pms_private.desk_migrated m where m.id=aa.id) and state in ('held','confirmed','external','maintenance') and start_date<_finish and end_date>_start) v),'[]'::json),
coalesce((select json_agg(v) from (select resource_id,first_day::text,last_day::text,label status from pms_private.desk_migrated where first_day<_finish and last_day>=_start) v),'[]'::json),
coalesce((select json_agg(v) from (select * from (select starts_at,ends_at,label from pms_private.desk_events union all select starts_at,ends_at,'Event · '||state from public.venue_event_windows where state<>'open' union all select starts_at,ends_at,'Tour · '||status from public.venue_tours where status in ('scheduled','confirmed','attended')) events where starts_at<(_finish::timestamp at time zone 'America/Chicago') and ends_at>(_start::timestamp at time zone 'America/Chicago') order by starts_at) v),'[]'::json)$$;
