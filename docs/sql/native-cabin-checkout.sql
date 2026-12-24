-- REVIEW ONLY. Apply after the existing native inventory guard in a disposable
-- database first. This revision changes sandbox lifecycle only; it is not a
-- production migration. No rates are seeded; owner approval and independent calendar
-- verification are required. No public or service-role access.
begin;
create table pms_private.native_cabin_rate_plan (
 id uuid primary key default gen_random_uuid(),
 resource_id text not null references pms_private.resource(id),
 start_date date not null, end_date date not null check(end_date>start_date),
 nightly_cents integer not null check(nightly_cents between 1 and 1000000),
 cleaning_cents integer not null check(cleaning_cents between 0 and 1000000),
 tax_bps integer not null check(tax_bps between 0 and 10000),
 tax_cleaning boolean not null,
 min_nights integer not null check(min_nights between 1 and 30),
 max_nights integer not null check(max_nights between min_nights and 30),
 max_guests integer not null check(max_guests between 1 and 30),
 policy text not null check(length(policy) between 10 and 8000),
 owner_reference text not null check(length(owner_reference) between 1 and 200),
 approved_at timestamptz not null,
 -- Exact independent inbound providers the owner verified for this cabin.
 required_providers text[] not null check(cardinality(required_providers)>0 and
 required_providers <@ array['Airbnb','Vrbo','Find A Place']::text[] and array_position(required_providers,null) is null),
 enabled boolean not null default false,
 exclude using gist(resource_id with =,daterange(start_date,end_date,'[)') with &&) where(enabled)
);
create table pms_private.native_cabin_checkout (
 id uuid primary key,
 reservation_id uuid not null unique references pms_private.reservation(id),
 rate_id uuid not null references pms_private.native_cabin_rate_plan(id),
 account_id text not null check(account_id ~ '^acct_[A-Za-z0-9]+$'),
 request_hash text not null check(request_hash ~ '^[a-f0-9]{64}$'),
 abuse_key text not null check(abuse_key ~ '^[a-f0-9]{64}$'),
 guests int not null check(guests between 1 and 30),
 lodging_cents bigint not null, cleaning_cents bigint not null, tax_cents bigint not null,
 total_cents bigint not null check(total_cents=lodging_cents+cleaning_cents+tax_cents and total_cents>0),
 agreed_policy text not null,
 expires_at timestamptz not null,
 session_id text unique check(session_id ~ '^cs_test_[A-Za-z0-9_]+$'),
 state text not null default 'created' check(state in ('created','session_open','not_paid','review','confirmed','expired')),
 created_at timestamptz not null default now(), checked_at timestamptz
);
alter table pms_private.native_cabin_rate_plan enable row level security;
alter table pms_private.native_cabin_checkout enable row level security;
revoke all on pms_private.native_cabin_rate_plan,pms_private.native_cabin_checkout from public,anon,authenticated,service_role,horsehead_runtime;
-- These narrowly-scoped SECURITY DEFINER functions intentionally expose only
-- approved prices/status, never the provider feed URLs or customer history.
create function pms_private.native_cabin_quote(rid text,a date,b date,g int)
returns table(rate_id uuid,name text,approved_at timestamptz,policy text,lodging bigint,cleaning int,tax bigint,total bigint)
language sql stable security definer set search_path=pg_catalog,pms_private as $$
select p.id,r.name,date_trunc('milliseconds',p.approved_at),p.policy,q.lodging,p.cleaning_cents,q.tax,q.lodging+p.cleaning_cents+q.tax
from native_cabin_rate_plan p join resource r on r.id=p.resource_id
cross join lateral (select (b-a)::bigint*p.nightly_cents lodging,
 round(((b-a)::numeric*p.nightly_cents+case when p.tax_cleaning then p.cleaning_cents else 0 end)*p.tax_bps/10000)::bigint tax) q
where p.resource_id=rid and p.enabled and p.approved_at<=now() and r.kind='lodging' and r.active
 and isfinite(a) and isfinite(b) and a>=(now() at time zone 'America/Chicago')::date
 and b<=((now() at time zone 'America/Chicago')::date+366) and b>a
 and b-a between p.min_nights and p.max_nights and g between 1 and p.max_guests
 and a>=p.start_date and b<=p.end_date
 and not exists(select from unnest(p.required_providers) z(provider) where not exists(
 select from lodge_feeds f where f.resource_id=rid and f.provider=z.provider and f.url is not null
 and not coalesce(f.problem,true) and f.checked_at>=now()-interval '45 minutes'))
 and not supplemental_inventory_conflict(rid,a::timestamp at time zone 'America/Chicago',b::timestamp at time zone 'America/Chicago')
 and not exists(select from allocation x join reservation y on y.id=x.reservation_id where x.resource_id=rid
 and x.start_date<b and x.end_date>a and x.state in ('held','confirmed','external','maintenance')
 and (x.state<>'held' or y.hold_expires_at>now()));
$$;

create function pms_private.native_cabin_start(req uuid,rid text,a date,b date,g int,
 expected_rate uuid,expected_at timestamptz,expected_policy text,expected_total bigint,
 guest_name text,guest_email text,guest_phone text,req_hash text,abuse text,account text)
returns table(booking_id uuid,session_id text,amount bigint,expires_at timestamptz,unit_name text)
language plpgsql security definer set search_path=pg_catalog,pms_private as $$
declare c native_cabin_checkout; q record; guest uuid; booking uuid; deadline timestamptz;
begin
 if req is null or req_hash!~'^[a-f0-9]{64}$' or abuse!~'^[a-f0-9]{64}$' or account!~'^acct_[A-Za-z0-9]+$'
 or guest_name is null or length(guest_name) not between 1 and 120
 or guest_email is null or length(guest_email) not between 3 and 240 or guest_email<>lower(btrim(guest_email)) or guest_email!~'^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
 or guest_phone is null or length(guest_phone) not between 7 and 25
 then raise exception 'Invalid booking request' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(7649861);
 select * into c from native_cabin_checkout where id=req for update;
 if found then
  if c.request_hash<>req_hash or c.account_id<>account or c.expires_at<=clock_timestamp() or c.state not in ('created','session_open','not_paid')
   then raise exception 'Booking request review' using errcode='22023'; end if;
  return query select c.reservation_id,c.session_id,c.total_cents,c.expires_at,r.name from resource r where r.id=rid;
  return;
 end if;
 -- Limit accidental/abusive parallel booking holds from a visitor. No raw IP retained.
 if (select count(*) from native_cabin_checkout x join reservation r on r.id=x.reservation_id
 where x.abuse_key=abuse and r.state='held' and r.hold_expires_at>now())>=2
 then raise exception 'Too many active holds' using errcode='22023'; end if;
 select * into q from native_cabin_quote(rid,a,b,g);
 if not found or q.rate_id is distinct from expected_rate or q.approved_at is distinct from expected_at
 or q.policy is distinct from expected_policy or q.total is distinct from expected_total
 then raise exception 'Quote no longer available' using errcode='23P01'; end if;
 -- Only reuse a native customer when all three self-reported contact fields agree
 -- exactly; never fuzzy-merge imported contacts or expose prior reservations.
 select cc.id into guest from customer cc where cc.email=guest_email and cc.name=guest_name and cc.phone=guest_phone
 and exists(select from reservation yy join native_cabin_checkout nn on nn.reservation_id=yy.id where yy.customer_id=cc.id)
 and (select count(*) from customer d where d.email=guest_email and d.name=guest_name and d.phone=guest_phone)=1;
 if guest is null then insert into customer(name,email,phone) values(guest_name,guest_email,guest_phone) returning id into guest; end if;
 deadline:=date_trunc('second',clock_timestamp())+interval '35 minutes';
 -- Checkout submission has a short deadline, but inventory must remain
 -- protected until canonical payment resolution. The guard lasts through
 -- the stay if a provider response is uncertain; verified unpaid expiry
 -- releases it earlier. Never let a generic expiry expose unresolved nights.
 booking:=create_hold('cabin',guest,array[rid],a,b,greatest(deadline,(b+1)::timestamp at time zone 'America/Chicago'),q.total,true);
 update reservation set contract_accepted_at=clock_timestamp() where id=booking;
 insert into native_cabin_checkout(id,reservation_id,rate_id,account_id,request_hash,abuse_key,guests,lodging_cents,cleaning_cents,tax_cents,total_cents,agreed_policy,expires_at)
 values(req,booking,q.rate_id,account,req_hash,abuse,g,q.lodging,q.cleaning,q.tax,q.total,q.policy,deadline);
 insert into audit_event(actor_id,action,entity_type,entity_id,detail)
 values('native-guest','approved_policy_accepted','reservation',booking::text,jsonb_build_object('rate_id',q.rate_id,'approved_at',q.approved_at));
 return query select booking,null::text,q.total,deadline,q.name;
end $$;

create function pms_private.native_cabin_attach(req uuid,acct text,sid text)
returns boolean language plpgsql security definer set search_path=pg_catalog,pms_private as $$
begin
 if sid is null or sid!~'^cs_test_[A-Za-z0-9_]+$' then return false;end if;
 update native_cabin_checkout x set session_id=sid,state='session_open'
 where x.id=req and x.account_id=acct and (x.session_id is null or x.session_id=sid)
 and x.state in ('created','session_open') and x.expires_at>clock_timestamp();
 return found;
end $$;
-- Trusted sandbox worker attaches only after the exact provider account,
-- request/reservation tags, amount, currency and expiry are read back.
create function pms_private.native_cabin_recover_attach(req uuid,acct text,sid text)
returns boolean language plpgsql security definer set search_path=pg_catalog,pms_private as $$
begin
 if sid is null or sid!~'^cs_test_[A-Za-z0-9_]+$' then return false;end if;
 perform pg_advisory_xact_lock(7649861);
 update native_cabin_checkout x set session_id=sid,state='session_open',checked_at=now()
 where x.id=req and x.account_id=acct and x.session_id is null and x.state='created'
 and exists(select from reservation r where r.id=x.reservation_id and r.state='held'
 and r.hold_expires_at>clock_timestamp())
 and exists(select from allocation a where a.reservation_id=x.reservation_id and a.state='held');
 return found;
end $$;
create function pms_private.native_cabin_unbound_check(req uuid,acct text)
returns void language plpgsql security definer set search_path=pg_catalog,pms_private as $$
begin
 perform pg_advisory_xact_lock(7649861);
 update native_cabin_checkout set checked_at=now(),
 state=case when expires_at<=clock_timestamp() then 'review' else state end
 where id=req and account_id=acct and session_id is null and state='created';
end $$;
create function pms_private.native_cabin_get(req uuid,acct text)
returns table(booking_id uuid,session_id text,amount bigint,expires_at timestamptz,unit_name text,arrival date,departure date,
 state text,booking_state text,guests int,cleaning bigint,lodging bigint,tax bigint)
language sql stable security definer set search_path=pg_catalog,pms_private as $$
select x.reservation_id,x.session_id,x.total_cents,x.expires_at,r.name,a.start_date,a.end_date,x.state,b.state,x.guests,x.cleaning_cents,x.lodging_cents,x.tax_cents
from native_cabin_checkout x join reservation b on b.id=x.reservation_id join allocation a on a.reservation_id=b.id join resource r on r.id=a.resource_id
where x.id=req and x.account_id=acct;
$$;
create function pms_private.native_cabin_note(req uuid,acct text,sid text,result text)
returns void language plpgsql security definer set search_path=pg_catalog,pms_private as $$
begin
 if result not in ('not_paid','review','expired') then return; end if;
 perform pg_advisory_xact_lock(7649861);
 if result='expired' then
  -- Contradictory provider state after a confirmation requires review;
  -- it must never tell a guest the payment is still verified or free nights.
  update native_cabin_checkout set state='review',checked_at=now()
    where id=req and account_id=acct and session_id=sid and state='confirmed';
  -- Only called after canonical test-session expiry and positive unpaid
  -- evidence; review/confirmed states never release, nor does a status alone.
  update native_cabin_checkout x set state='expired',checked_at=now()
  where x.id=req and x.account_id=acct and x.session_id=sid and x.state in ('session_open','not_paid')
   and x.expires_at-interval '60 seconds'<=clock_timestamp()
   and exists(select from reservation r where r.id=x.reservation_id and r.state='held')
   and not exists(select from payment_reference p join payment_snapshot n on n.payment_reference_id=p.id
      where p.reservation_id=x.reservation_id and (n.net_paid_cents>0 or n.disputed or n.reversed));
  if found then
   update reservation r set state='expired',hold_expires_at=clock_timestamp()
     from native_cabin_checkout x where x.id=req and r.id=x.reservation_id and r.state='held';
   update allocation a set state='released' from native_cabin_checkout x
     where x.id=req and a.reservation_id=x.reservation_id and a.state='held';
  end if;
 else
  update native_cabin_checkout x set state=case when x.state in ('confirmed','expired') then 'review' else result end,checked_at=now()
   where x.id=req and x.account_id=acct and x.session_id=sid and x.state<>'review' and (x.state<>'expired' or result='review');
 end if;
end $$;
-- Provider canonical GET verification occurs server-side before calling this
-- routine. A browser cannot invoke it directly. Never label polling evidence
-- as a signed webhook; use a synthetic, deterministic integration event key.
create function pms_private.native_cabin_confirm(req uuid,acct text,sid text,pi text,net bigint,verified timestamptz)
returns text language plpgsql security definer set search_path=pg_catalog,pms_private as $$
declare c native_cabin_checkout; ref uuid; evt uuid; outcome text;
begin
 perform pg_advisory_xact_lock(7649861);
 select * into c from native_cabin_checkout where id=req and account_id=acct and session_id=sid for update;
 if not found or pi is null or pi!~'^pi_[A-Za-z0-9_]+$' or net is null or net<>c.total_cents or verified is null or verified>clock_timestamp() or verified<clock_timestamp()-interval '2 minutes'
 then return 'review'; end if;
 if c.state='confirmed' then
  if exists(select from payment_reference p where p.reservation_id=c.reservation_id and p.provider='stripe' and p.provider_account_id=acct and p.reference=pi)
    and exists(select from reservation r where r.id=c.reservation_id and r.state='confirmed')
  then update native_cabin_checkout set checked_at=now() where id=req;return 'confirmed';end if;
  update native_cabin_checkout set state='review',checked_at=now() where id=req;return 'review';
 end if;
 insert into payment_reference(reservation_id,provider,provider_account_id,reference) values(c.reservation_id,'stripe',acct,pi)
 on conflict(provider,provider_account_id,reference) do nothing;
 select id into ref from payment_reference where provider='stripe' and provider_account_id=acct and reference=pi and reservation_id=c.reservation_id;
 if ref is null then update native_cabin_checkout set state='review',checked_at=now() where id=req;return 'review'; end if;
 insert into integration_event(provider,account_id,event_id) values('stripe',acct,'canonical_native_checkout:'||sid)
 on conflict(provider,account_id,event_id) do nothing;
 select id into evt from integration_event where provider='stripe' and account_id=acct and event_id='canonical_native_checkout:'||sid;
 insert into payment_snapshot(payment_reference_id,integration_event_id,net_paid_cents,currency,verified_at) values(ref,evt,net,'USD',verified)
 on conflict(integration_event_id) do nothing;
 if c.state='review' then
  update integration_event set status='review',last_error_code='native_prior_review' where id=evt and status='pending';
  update native_cabin_checkout set checked_at=now() where id=req;
  return 'review';
 end if;
 -- A required direct provider cannot disappear between the hold and payment.
 if not exists(select from native_cabin_rate_plan p join resource r on r.id=p.resource_id
  where p.id=c.rate_id and r.active and not exists(
  select from unnest(p.required_providers) z(provider) where not exists(
  select from lodge_feeds f where f.resource_id=r.id and f.provider=z.provider and f.url is not null
  and not coalesce(f.problem,true) and f.checked_at>=now()-interval '45 minutes')))
 then update integration_event set status='review',last_error_code='native_feed_unverified' where id=evt;
 update native_cabin_checkout set state='review',checked_at=now() where id=req;return 'review';end if;
 outcome:=apply_payment(evt);
 if outcome='processed' and exists(select from reservation where id=c.reservation_id and state='confirmed')
 then update native_cabin_checkout set state='confirmed',checked_at=now() where id=req;return 'confirmed'; end if;
 update native_cabin_checkout set state='review',checked_at=now() where id=req;
 return 'review';
end $$;
-- Verified adverse canonical snapshot, never a refund or release instruction.
create function pms_private.native_cabin_risk(req uuid,acct text,sid text,pi text,net bigint,dispute boolean,reversal boolean,verified timestamptz)
returns void language plpgsql security definer set search_path=pg_catalog,pms_private as $$
declare c native_cabin_checkout; ref uuid; evt uuid;
begin
 perform pg_advisory_xact_lock(7649861);
 select * into c from native_cabin_checkout where id=req and account_id=acct and session_id=sid for update;
 if not found or pi is null or pi!~'^pi_[A-Za-z0-9_]+$' or net is null or net<0
 or dispute is null or reversal is null or (net=c.total_cents and not dispute and not reversal)
 or verified is null or verified>clock_timestamp() or verified<clock_timestamp()-interval '2 minutes' then return; end if;
 insert into payment_reference(reservation_id,provider,provider_account_id,reference) values(c.reservation_id,'stripe',acct,pi)
 on conflict(provider,provider_account_id,reference) do nothing;
 select id into ref from payment_reference where provider='stripe' and provider_account_id=acct and reference=pi and reservation_id=c.reservation_id;
 if ref is not null then
  insert into integration_event(provider,account_id,event_id,status,last_error_code)
    values('stripe',acct,'canonical_native_risk:'||sid||':'||pi||':'||net||':'||dispute||':'||reversal,'review','native_payment_risk')
    on conflict(provider,account_id,event_id) do nothing;
  select id into evt from integration_event where provider='stripe' and account_id=acct
    and event_id='canonical_native_risk:'||sid||':'||pi||':'||net||':'||dispute||':'||reversal;
  insert into payment_snapshot(payment_reference_id,integration_event_id,net_paid_cents,currency,verified_at,disputed,reversed)
   values(ref,evt,net,'USD',verified,dispute,reversal) on conflict(integration_event_id) do nothing;
 end if;
 update native_cabin_checkout set state='review',checked_at=now() where id=req;
end $$;
create function pms_private.native_cabin_pending(acct text)
returns table(id uuid) language sql stable security definer set search_path=pg_catalog,pms_private as $$
 select x.id from native_cabin_checkout x where x.account_id=acct and (
 (x.state='created' and x.session_id is null and x.created_at<now()-interval '1 minute')
 or (x.session_id is not null and x.state in ('session_open','not_paid'))
 or (x.session_id is not null and x.state='confirmed' and coalesce(x.checked_at,x.created_at)<now()-interval '1 hour'
  and exists(select from allocation a where a.reservation_id=x.reservation_id and a.end_date>=(now() at time zone 'America/Chicago')::date-30)))
 order by case when x.state='confirmed' then 1 else 0 end,coalesce(x.checked_at,x.created_at),x.id limit 5;
$$;
revoke all on function pms_private.native_cabin_quote(text,date,date,int),
 pms_private.native_cabin_start(uuid,text,date,date,int,uuid,timestamptz,text,bigint,text,text,text,text,text,text),
 pms_private.native_cabin_attach(uuid,text,text),pms_private.native_cabin_get(uuid,text),
 pms_private.native_cabin_note(uuid,text,text,text),pms_private.native_cabin_confirm(uuid,text,text,text,bigint,timestamptz),
 pms_private.native_cabin_recover_attach(uuid,text,text),pms_private.native_cabin_unbound_check(uuid,text),
 pms_private.native_cabin_risk(uuid,text,text,text,bigint,boolean,boolean,timestamptz),pms_private.native_cabin_pending(text) from public,anon,authenticated,service_role,horsehead_runtime;
grant execute on function pms_private.native_cabin_quote(text,date,date,int),
 pms_private.native_cabin_start(uuid,text,date,date,int,uuid,timestamptz,text,bigint,text,text,text,text,text,text),
 pms_private.native_cabin_attach(uuid,text,text),pms_private.native_cabin_get(uuid,text),
 pms_private.native_cabin_note(uuid,text,text,text),pms_private.native_cabin_confirm(uuid,text,text,text,bigint,timestamptz),
 pms_private.native_cabin_recover_attach(uuid,text,text),pms_private.native_cabin_unbound_check(uuid,text),
 pms_private.native_cabin_risk(uuid,text,text,text,bigint,boolean,boolean,timestamptz),pms_private.native_cabin_pending(text) to horsehead_runtime;
commit;
