-- HOLD: isolated sandbox fixture and future review only; no live migration.
-- Apply after native checkout, durable sandbox inbox and staff schema.
begin;
create table pms_private.native_cabin_webhook_review (
 provider text not null default 'stripe' check(provider='stripe'),
 account_id text not null,
 event_id text not null,
 outcome text not null check(outcome in ('checked','review','not_native','retry')),
 reservation_id uuid references pms_private.reservation(id),
 checked_at timestamptz not null default now(),
 primary key(provider,account_id,event_id),
 foreign key(provider,account_id,event_id) references pms_private.webhook_inbox(provider,account_id,event_id)
);
alter table pms_private.native_cabin_webhook_review enable row level security;
revoke all on pms_private.native_cabin_webhook_review from public,anon,authenticated,service_role,horsehead_runtime;
-- Separate consumption cursor: generic finance shadow review does not consume
-- the native delivery, and native processing never changes the generic queue.
create function pms_private.native_cabin_delivery_candidates(acct text)
returns table(account_id text,event_id text,event_type text,entity_id text)
language sql stable security definer set search_path=pg_catalog,pms_private as $$
 select i.account_id,i.event_id,i.event_type,i.entity_id
 from webhook_inbox i left join native_cabin_webhook_review w using(provider,account_id,event_id)
 where i.provider='stripe' and i.account_id=acct
 and i.event_type in ('checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed',
 'payment_intent.succeeded','payment_intent.payment_failed','charge.refunded','charge.dispute.created','charge.dispute.closed')
 and (w.event_id is null or (w.outcome='retry' and w.checked_at<now()-interval '5 minutes'))
 order by coalesce(w.checked_at,i.received_at),i.event_id limit 3
$$;
create function pms_private.native_cabin_delivery_record(acct text,event text,result text,booking uuid)
returns void language plpgsql security definer set search_path=pg_catalog,pms_private as $$
begin
 if result is null or result not in ('checked','review','not_native','retry') then return;end if;
 if booking is not null and not exists(select from native_cabin_checkout where reservation_id=booking and account_id=acct) then return;end if;
 if result='checked' and booking is null then return;end if;
 insert into native_cabin_webhook_review(provider,account_id,event_id,outcome,reservation_id)
 select 'stripe',i.account_id,i.event_id,result,booking from webhook_inbox i
 where i.provider='stripe' and i.account_id=acct and i.event_id=event
 on conflict(provider,account_id,event_id) do update set outcome=excluded.outcome,reservation_id=excluded.reservation_id,checked_at=now()
 where native_cabin_webhook_review.outcome='retry';
end $$;
-- Server-authorized read only. No contact details, raw provider IDs, secret
-- URLs, tokens, communication bodies, card data or write controls.
create function pms_private.native_cabin_review_list(actor text,version integer)
returns table(reservation_id uuid,unit_name text,arrival date,departure date,expected_cents bigint,checkout_state text,booking_state text,
 allocation_count integer,blocked_count integer,session_attached boolean,checkout_deadline timestamptz,hold_until timestamptz,checked_at timestamptz,
 verified_cents bigint,payment_checked_at timestamptz,disputed boolean,reversed boolean,delivery_reviews integer)
language plpgsql stable security definer set search_path=pg_catalog,pms_private as $$
begin
 if actor is null or actor='bootstrap' or version is null or not exists(select from public.venue_staff_users u
    where u.email=actor and u.enabled and u.role in ('owner','manager') and u.session_version=version)
 then raise exception 'Management access required' using errcode='42501';end if;
 return query
 select c.reservation_id,resource.name::text,a.arrival,a.departure,c.total_cents,c.state,r.state,
 a.allocation_count,a.blocked_count,c.session_id is not null,c.expires_at,r.hold_expires_at,c.checked_at,
 snap.net_paid_cents,snap.verified_at,snap.disputed,snap.reversed,coalesce(delivery.n,0)
 from native_cabin_checkout c join reservation r on r.id=c.reservation_id
 join native_cabin_rate_plan plan on plan.id=c.rate_id join resource on resource.id=plan.resource_id
 cross join lateral (select min(x.start_date) arrival,max(x.end_date) departure,count(*)::int allocation_count,
   count(*) filter(where x.state in ('held','confirmed','maintenance','external'))::int blocked_count from allocation x where x.reservation_id=r.id) a
 left join lateral (select s.net_paid_cents,s.verified_at,s.disputed,s.reversed from payment_reference p
  join payment_snapshot s on s.payment_reference_id=p.id where p.reservation_id=r.id and p.provider='stripe' and p.provider_account_id=c.account_id
  order by s.verified_at desc,s.id limit 1) snap on true
 left join lateral (select count(*)::int n from native_cabin_webhook_review w where w.reservation_id=r.id and w.account_id=c.account_id and w.outcome='review') delivery on true
 order by case when c.state='review' or c.state='confirmed' and r.state<>'confirmed' or coalesce(delivery.n,0)>0 then 0
    when c.state in ('created','session_open','not_paid') then 1 else 2 end,c.created_at desc,c.id
 limit 100;
end $$;
create function pms_private.native_cabin_review_summary(actor text,version integer)
returns table(unmatched_reviews integer,retrying_deliveries integer)
language plpgsql stable security definer set search_path=pg_catalog,pms_private as $$
begin
 if actor is null or actor='bootstrap' or version is null or not exists(select from public.venue_staff_users u
    where u.email=actor and u.enabled and u.role in ('owner','manager') and u.session_version=version)
 then raise exception 'Management access required' using errcode='42501';end if;
 return query select count(*) filter(where w.outcome='review' and w.reservation_id is null)::int,
 count(*) filter(where w.outcome='retry')::int from native_cabin_webhook_review w;
end $$;
revoke all on function pms_private.native_cabin_delivery_candidates(text),pms_private.native_cabin_delivery_record(text,text,text,uuid),
 pms_private.native_cabin_review_list(text,integer),pms_private.native_cabin_review_summary(text,integer) from public,anon,authenticated,service_role,horsehead_runtime;
grant execute on function pms_private.native_cabin_delivery_candidates(text),pms_private.native_cabin_delivery_record(text,text,text,uuid),
 pms_private.native_cabin_review_list(text,integer),pms_private.native_cabin_review_summary(text,integer) to horsehead_runtime;
commit;
