-- Horsehead CRM source reconciliation: private data only, review-only inquiries.
-- Apply after the existing native PMS, archived Hostaway/VenueX and Outlook tables.
-- Does not write messages, provider records, guest billing, allocation or calendar state.
begin;
select pg_advisory_xact_lock(7649861);

create table if not exists pms_private.crm_customer_source (
  source_kind text not null check(source_kind in ('venuex_lead','hostaway_stay','venue_lead')),
  source_id text not null,
  customer_id uuid not null references pms_private.customer(id),
  evidence text not null check(evidence in ('source_only','corroborated')),
  observed_at timestamptz not null default now(),
  primary key(source_kind,source_id)
);
create index if not exists crm_customer_source_profile on pms_private.crm_customer_source(customer_id);
alter table pms_private.crm_customer_source enable row level security;
revoke all on pms_private.crm_customer_source from public,anon,authenticated;
grant select,insert on pms_private.crm_customer_source to horsehead_runtime;
drop policy if exists crm_source_runtime on pms_private.crm_customer_source;
create policy crm_source_runtime on pms_private.crm_customer_source to horsehead_runtime
  using(true) with check(true);

-- Stable source IDs, not names, are the primary identity keys. A group may
-- consolidate only exact name+direct email+valid phone and no conflicting
-- email/phone evidence. The source's contact values are deliberately NOT
-- copied into the canonical address/phone columns or treated as consent.
create temporary table crm_source_plan on commit drop as
with raw as (
  select 'venuex_lead'::text kind,l.legacy_key source_id,l.name, l.email,l.phone_raw phone,l.email_is_marketplace_relay relay
    from public.venue_legacy_leads l where not l.outbound_allowed
  union all
  select 'hostaway_stay',r.id::text,h.guest,h.email,h.phone,false
    from pms_private.reservation r
    join pms_private.desk_stays d on d.reservation_id=r.external_id
    join pms_private.lodge_stay_guest g on g.stay_id=d.reservation_id
    join pms_private.ha_archive h on h.id=d.reservation_id
    where r.source='hostaway' and r.source_account='horsehead-dec18'
      and h.arrival::text=d.arrival and h.departure::text=d.departure
      and h.channel=d.channel and trim(h.guest)=trim(g.guest) and not h.outbound_allowed
), cleaned as (
  select kind,source_id,trim(name) display_name,
    lower(regexp_replace(trim(name),'[[:space:]]+',' ','g')) norm_name,
    case when not coalesce(relay,true)
      and lower(trim(email)) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      and length(trim(email))<=254
      and split_part(lower(trim(email)),'@',1) !~ '^(no[-_.]?reply|mailer[-_.]?daemon|postmaster|bounce|notification|notify|support|info|contact|sales|booking|reservations)$'
      and split_part(lower(trim(email)),'@',2) !~ '(horseheadlakelodge[.]com|(^|[.])(airbnb|vrbo|homeaway|hostaway|theknot|weddingwire|weddingpro|eventective|venuex|zola)[.])'
      then lower(trim(email)) end norm_email,
    case when regexp_replace(phone,'[^0-9]','','g') ~ '^1?[2-9][0-9]{2}[2-9][0-9]{6}$'
      then right(regexp_replace(phone,'[^0-9]','','g'),10) end norm_phone
    from raw where nullif(trim(name),'') is not null
), keys as (
  select n.*,
    case when n.norm_email is not null and n.norm_phone is not null
      and not exists(select 1 from cleaned x
        where (x.norm_email=n.norm_email or x.norm_phone=n.norm_phone)
          and (x.norm_name is distinct from n.norm_name or x.norm_email is distinct from n.norm_email
            or x.norm_phone is distinct from n.norm_phone))
      then min(kind||':'||source_id) over(partition by norm_name,norm_email,norm_phone)
      else kind||':'||source_id end canonical_key
  from cleaned n
), prior as (
  select k.*,coalesce(m.customer_id,r.customer_id) prior_id,
    (m.customer_id is not null and r.customer_id is not null and m.customer_id<>r.customer_id) conflict
  from keys k
  left join pms_private.crm_customer_source m on m.source_kind=k.kind and m.source_id=k.source_id
  left join pms_private.reservation r on k.kind='hostaway_stay' and r.id::text=k.source_id
), grouped as (
  select canonical_key,count(*) n,
     count(distinct prior_id) mapped_count,
     min(prior_id::text)::uuid mapped,bool_or(conflict) conflict
    from prior group by canonical_key
)
select k.kind,k.source_id,k.display_name,
  coalesce(k.prior_id,
    case when g.mapped_count=1 and not g.conflict then g.mapped
         when g.mapped_count>1 or g.conflict then md5('horsehead-crm-source-v1:'||k.kind||':'||k.source_id)::uuid
         else md5('horsehead-crm-source-v1:'||k.canonical_key)::uuid end) customer_id,
  case when g.n>1 and g.mapped_count<2 and not g.conflict then 'corroborated' else 'source_only' end evidence
 from prior k join grouped g using(canonical_key);

-- Pre-existing links are not overwritten; conflicting pre-existing profiles
-- prevent consolidation. The source map records provenance and leaves
-- unresolved joins for owner review.
insert into pms_private.customer(id,name)
 select customer_id,min(display_name) from crm_source_plan group by customer_id
 on conflict(id) do nothing;
insert into pms_private.crm_customer_source(source_kind,source_id,customer_id,evidence)
 select kind,source_id,customer_id,evidence from crm_source_plan
 on conflict(source_kind,source_id) do nothing;
update pms_private.reservation r set customer_id=m.customer_id
 from pms_private.crm_customer_source m
 where m.source_kind='hostaway_stay' and m.source_id=r.id::text
   and r.source='hostaway' and r.source_account='horsehead-dec18' and r.customer_id is null;

-- Historical and new mail are native CRM *review* records, never automated
-- jobs, offers or won opportunities. Original stages/contacts remain intact.
insert into pms_private.lead_source(name,intake_mode,enabled)
 select distinct name,'unverified',false from (values
 ('website'),('outlook'),('weddingwire'),('the-knot'),('eventective'),('zola'),
 ('here-comes-the-guide'),('tripleseat'),('i-do-society'),('public-calendar'),('staff'),('legacy'),('direct'),('agent'),('other')
 ) x(name) on conflict(name) do nothing;

create or replace function pms_private.crm_source_name(raw text) returns text
language sql immutable set search_path=pg_catalog,pms_private as $$
 select case lower(trim(raw))
 when 'website form' then 'website' when 'the knot' then 'the-knot'
 when 'public calendar' then 'public-calendar'
 when 'website' then 'website' when 'outlook' then 'outlook' when 'weddingwire' then 'weddingwire'
 when 'the-knot' then 'the-knot' when 'eventective' then 'eventective' when 'zola' then 'zola'
 when 'here-comes-the-guide' then 'here-comes-the-guide' when 'tripleseat' then 'tripleseat'
 when 'i-do-society' then 'i-do-society' when 'public-calendar' then 'public-calendar'
 when 'staff' then 'staff' when 'legacy' then 'legacy' when 'direct' then 'direct' when 'agent' then 'agent'
 else 'other' end
$$;
revoke all on function pms_private.crm_source_name(text) from public,anon,authenticated;
grant execute on function pms_private.crm_source_name(text) to horsehead_runtime;

insert into pms_private.inquiry(customer_id,source_id,source_account,external_id,stage,occurred_at,automation_mode)
select m.customer_id,s.id,'venuex_review',l.legacy_key,'review',l.inquiry_date::timestamp at time zone 'America/Chicago','off'
 from public.venue_legacy_leads l
 join pms_private.crm_customer_source m on m.source_kind='venuex_lead' and m.source_id=l.legacy_key
 join pms_private.lead_source s on s.name=pms_private.crm_source_name(l.source_raw)
 where l.inquiry_date is not null and not l.outbound_allowed
 on conflict(source_id,source_account,external_id) do nothing;

-- One source message -> one safe review row. Reply-to (even if present) and
-- body matches are NOT identity proof. No customer or automation assignment.
insert into pms_private.inquiry(source_id,source_account,external_id,stage,occurred_at,automation_mode)
select s.id,'outlook_review',c.external_id,'review',c.received_at,'off'
 from pms_private.outlook_capture c join pms_private.lead_source s on s.name=pms_private.crm_source_name(c.source)
 where c.received_at is not null
 on conflict(source_id,source_account,external_id) do nothing;
create or replace function pms_private.crm_capture_review() returns trigger
language plpgsql set search_path=pg_catalog,pms_private as $$
begin
  insert into inquiry(source_id,source_account,external_id,stage,occurred_at,automation_mode)
  select s.id,'outlook_review',new.external_id,'review',new.received_at,'off'
  from lead_source s where s.name=pms_private.crm_source_name(new.source) and new.received_at is not null
  on conflict(source_id,source_account,external_id) do nothing;
  return new;
end;
$$;
revoke all on function pms_private.crm_capture_review() from public,anon,authenticated;
grant execute on function pms_private.crm_capture_review() to horsehead_runtime;
drop trigger if exists crm_capture_review on pms_private.outlook_capture;
create trigger crm_capture_review after insert on pms_private.outlook_capture
  for each row execute function pms_private.crm_capture_review();

-- Historical tour entries are explicitly review-only records. Link contact
-- only after name, direct email and phone agree and a unique canonical source
-- identity is found. Do not call graph, change venue_tours or reserve inventory.
create unique index if not exists crm_tour_source_unique on pms_private.tour(source,external_id)
 where source in ('venuex_review','venue_native');
insert into pms_private.tour(customer_id,starts_at,ends_at,status,source,external_id)
select candidate.customer_id,t.starts_at,t.ends_at,'review','venuex_review',t.legacy_key
 from public.venue_legacy_tours t
 left join lateral (
  select min(m.customer_id::text)::uuid customer_id
  from public.venue_legacy_leads l
    join pms_private.crm_customer_source m on m.source_kind='venuex_lead' and m.source_id=l.legacy_key
  where not l.email_is_marketplace_relay and not l.outbound_allowed
    and lower(trim(l.email))=lower(trim(t.email))
    and l.email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    and split_part(lower(trim(l.email)),'@',1) !~ '^(no[-_.]?reply|mailer[-_.]?daemon|postmaster|bounce|notification|notify|support|info|contact|sales|booking|reservations)$'
    and split_part(lower(trim(l.email)),'@',2) !~ '(horseheadlakelodge[.]com|(^|[.])(airbnb|vrbo|homeaway|hostaway|theknot|weddingwire|weddingpro|eventective|venuex|zola)[.])'
    and lower(regexp_replace(trim(l.name),'[[:space:]]+',' ','g'))=lower(regexp_replace(trim(t.name),'[[:space:]]+',' ','g'))
    and regexp_replace(l.phone_raw,'[^0-9]','','g') ~ '^1?[2-9][0-9]{2}[2-9][0-9]{6}$'
    and regexp_replace(t.phone_raw,'[^0-9]','','g') ~ '^1?[2-9][0-9]{2}[2-9][0-9]{6}$'
    and right(regexp_replace(l.phone_raw,'[^0-9]','','g'),10)=right(regexp_replace(t.phone_raw,'[^0-9]','','g'),10)
    and not exists(select 1 from public.venue_legacy_leads x where lower(trim(x.email))=lower(trim(t.email))
      and (x.email_is_marketplace_relay or lower(regexp_replace(trim(x.name),'[[:space:]]+',' ','g')) is distinct from lower(regexp_replace(trim(t.name),'[[:space:]]+',' ','g'))
        or not coalesce(regexp_replace(x.phone_raw,'[^0-9]','','g') ~ '^1?[2-9][0-9]{2}[2-9][0-9]{6}$'
          and right(regexp_replace(x.phone_raw,'[^0-9]','','g'),10)=right(regexp_replace(t.phone_raw,'[^0-9]','','g'),10),false)))
  having count(distinct m.customer_id)=1
 ) candidate on true
 where t.starts_at<t.ends_at
 on conflict(source,external_id) where source in ('venuex_review','venue_native') do nothing;

-- Ongoing real lead/tour mirror. Existing venue rows are still the operational
-- source of truth. Source IDs bind identities; an email alone does not merge
-- historical people. No automatic outreach or native booking occurs here.
create or replace function pms_private.crm_mirror_venue_lead(p_id uuid,p_name text,p_source text,p_received timestamptz) returns uuid
language plpgsql set search_path=pg_catalog,pms_private as $$
declare profile_id uuid;
begin
  select customer_id into profile_id from crm_customer_source where source_kind='venue_lead' and source_id=p_id::text;
  if profile_id is null then
    profile_id:=md5('horsehead-crm-source-v1:venue_lead:'||p_id::text)::uuid;
    insert into customer(id,name) values(profile_id,coalesce(nullif(trim(p_name),''),'Contact pending')) on conflict(id) do nothing;
    insert into crm_customer_source(source_kind,source_id,customer_id,evidence)
      values('venue_lead',p_id::text,profile_id,'source_only') on conflict(source_kind,source_id) do nothing;
    select customer_id into profile_id from crm_customer_source where source_kind='venue_lead' and source_id=p_id::text;
  end if;
  insert into inquiry(customer_id,source_id,source_account,external_id,stage,occurred_at,automation_mode)
  select profile_id,s.id,'venue_native',p_id::text,'review',p_received,'off'
   from lead_source s where s.name=pms_private.crm_source_name(p_source)
  on conflict(source_id,source_account,external_id) do nothing;
  return profile_id;
end;
$$;
revoke all on function pms_private.crm_mirror_venue_lead(uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function pms_private.crm_mirror_venue_lead(uuid,text,text,timestamptz) to horsehead_runtime;

create or replace function pms_private.crm_venue_lead_trigger() returns trigger
language plpgsql set search_path=pg_catalog,pms_private as $$
begin
 perform pms_private.crm_mirror_venue_lead(new.id,new.name,new.first_source,new.received_at);
 return new;
end;
$$;
revoke all on function pms_private.crm_venue_lead_trigger() from public,anon,authenticated;
grant execute on function pms_private.crm_venue_lead_trigger() to horsehead_runtime;
drop trigger if exists crm_venue_lead_trigger on public.venue_leads;
create trigger crm_venue_lead_trigger after insert on public.venue_leads
 for each row execute function pms_private.crm_venue_lead_trigger();
select count(pms_private.crm_mirror_venue_lead(l.id,l.name,l.first_source,l.received_at)) from public.venue_leads l;

create or replace function pms_private.crm_venue_tour_trigger() returns trigger
language plpgsql set search_path=pg_catalog,pms_private as $$
declare profile_id uuid;
begin
 select customer_id into profile_id from crm_customer_source where source_kind='venue_lead' and source_id=new.lead_id::text;
 insert into tour(customer_id,starts_at,ends_at,status,source,external_id)
 values(profile_id,new.starts_at,new.ends_at,new.status,'venue_native',new.id::text)
 on conflict(source,external_id) where source in ('venuex_review','venue_native')
 do update set starts_at=excluded.starts_at,ends_at=excluded.ends_at,status=excluded.status,
 customer_id=coalesce(tour.customer_id,excluded.customer_id);
 return new;
end;
$$;
revoke all on function pms_private.crm_venue_tour_trigger() from public,anon,authenticated;
grant execute on function pms_private.crm_venue_tour_trigger() to horsehead_runtime;
drop trigger if exists crm_venue_tour_trigger on public.venue_tours;
create trigger crm_venue_tour_trigger after insert or update of starts_at,ends_at,status on public.venue_tours
 for each row execute function pms_private.crm_venue_tour_trigger();
insert into pms_private.tour(customer_id,starts_at,ends_at,status,source,external_id)
select m.customer_id,t.starts_at,t.ends_at,t.status,'venue_native',t.id::text from public.venue_tours t
 left join pms_private.crm_customer_source m on m.source_kind='venue_lead' and m.source_id=t.lead_id::text
 on conflict(source,external_id) where source in ('venuex_review','venue_native') do nothing;

-- Aggregate audit proof only; no contact details or provider credentials.
insert into pms_private.audit_event(actor_id,action,entity_type,entity_id,detail)
select 'migration','crm_source_reconciliation','customer','crm-source-v1',
 jsonb_build_object('contacts',(select count(*) from pms_private.crm_customer_source),
 'reservations',(select count(*) from pms_private.reservation where source='hostaway' and customer_id is not null),
 'review_inquiries',(select count(*) from pms_private.inquiry where source_account in ('venuex_review','outlook_review')),
 'review_tours',(select count(*) from pms_private.tour where source='venuex_review'))
where not exists (select 1 from pms_private.audit_event where actor_id='migration' and action='crm_source_reconciliation' and entity_id='crm-source-v1');
commit;
