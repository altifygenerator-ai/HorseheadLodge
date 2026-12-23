-- Review-only, apply after native-cabin-checkout.sql and staff schema.
-- This is a draft pricing register. It cannot enable direct booking.
begin;
create table pms_private.native_cabin_rate_draft (
 id uuid primary key default gen_random_uuid(), resource_id text not null references pms_private.resource(id),
 start_date date not null, end_date date not null check(end_date>start_date),
 nightly_cents int not null check(nightly_cents between 1 and 1000000),
 cleaning_cents int check(cleaning_cents between 0 and 1000000),
 capacity int not null check(capacity between 1 and 30),
 tax_bps int check(tax_bps between 0 and 10000), tax_cleaning boolean,
 min_nights int check(min_nights between 1 and 30), max_nights int check(max_nights between min_nights and 30),
 policy text check(length(policy)<=8000),
 additional_pricing text check(length(additional_pricing)<=2000),
 source_reference text not null check(length(source_reference) between 1 and 200),
 owner_email text not null, owner_verified_at timestamptz,
 created_at timestamptz not null default now()
);
alter table pms_private.native_cabin_rate_draft enable row level security;
revoke all on pms_private.native_cabin_rate_draft from public,anon,authenticated,service_role,horsehead_runtime;
create function pms_private.native_cabin_draft_save(actor text,rid text,a date,b date,nightly int,cleaning int,guests int,tax int,tax_on_cleaning boolean,min_stay int,max_stay int,terms text,extras text,source text,verified boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,pms_private as $$
declare result uuid;
begin
 if not exists(select from public.venue_staff_users where email=actor and role='owner' and enabled)
 then raise exception 'owner access required' using errcode='42501'; end if;
 if not exists(select from resource where id=rid and kind='lodging') then raise exception 'invalid resource' using errcode='22023';end if;
 if verified and (cleaning is null or tax is null or tax_on_cleaning is null or min_stay is null or max_stay is null or length(trim(coalesce(terms,'')))<10 or length(trim(coalesce(extras,'')))<3)
 then raise exception 'verified rules must be complete' using errcode='22023';end if;
 insert into native_cabin_rate_draft(resource_id,start_date,end_date,nightly_cents,cleaning_cents,capacity,tax_bps,tax_cleaning,min_nights,max_nights,policy,additional_pricing,source_reference,owner_email,owner_verified_at)
 values(rid,a,b,nightly,cleaning,guests,tax,tax_on_cleaning,min_stay,max_stay,terms,extras,source,actor,case when verified then now() end) returning id into result;
 return result;
end $$;
create function pms_private.native_cabin_draft_list(actor text)
returns setof pms_private.native_cabin_rate_draft
language sql stable security definer set search_path=pg_catalog,pms_private as $$
 select d.* from native_cabin_rate_draft d where exists(select from public.venue_staff_users where email=actor and role='owner' and enabled) order by created_at desc limit 100;
$$;
revoke execute on function pms_private.native_cabin_draft_save(text,text,date,date,int,int,int,int,boolean,int,int,text,text,text,boolean),pms_private.native_cabin_draft_list(text) from public,anon,authenticated,service_role;
grant execute on function pms_private.native_cabin_draft_save(text,text,date,date,int,int,int,int,boolean,int,int,text,text,text,boolean),pms_private.native_cabin_draft_list(text) to horsehead_runtime;
commit;
