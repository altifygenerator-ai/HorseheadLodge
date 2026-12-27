-- DISPOSABLE DATABASE REVIEW ONLY. Additive pricing review model, never a
-- production migration or a guest quote. No rates are seeded, no live plans,
-- no provider, checkout, hold, receipt or messaging path is changed.
begin;
create table pms_private.native_cabin_pricing_review_v2 (
 id uuid primary key default gen_random_uuid(),
 resource_id text not null references pms_private.resource(id),
 start_date date not null, end_date date not null,
 nightly_cents integer not null check(nightly_cents between 1 and 1000000),
 cleaning_cents integer check(cleaning_cents between 0 and 1000000),
 capacity integer not null check(capacity between 1 and 30),
 min_nights integer check(min_nights between 1 and 365),
 max_nights integer check(max_nights between 1 and 365),
 -- None is an explicit decision, not the same as an unknown (NULL) setting.
 extra_mode text check(extra_mode in ('none','per_night','per_stay')),
 extra_threshold integer check(extra_threshold between 0 and 29),
 extra_cents integer check(extra_cents between 0 and 1000000),
 discount_mode text check(discount_mode in ('none','highest_threshold_only')),
 discount_rounding text check(discount_rounding='per_component_half_up'),
 tax_mode text check(tax_mode in ('none','separate')),
 tax_rounding text check(tax_rounding='each_tax_half_up'),
 -- The calculator does not yet model pets, optional services or other fees.
 -- An explicit decision that no additional fees apply is required to calculate.
 other_fee_mode text check(other_fee_mode in ('none','unsupported')),
 policy text check(length(policy)<=8000),
 source_reference text not null check(length(trim(source_reference)) between 1 and 500),
 owner_reference text check(length(trim(owner_reference)) between 1 and 500),
 approved_at timestamptz,
 created_at timestamptz not null default now(),
 check(isfinite(start_date) and isfinite(end_date) and end_date>start_date),
 check(max_nights>=min_nights),
 check(extra_threshold<capacity),
 check((approved_at is null)=(owner_reference is null)),
 check(extra_mode is distinct from 'none' or (extra_threshold is null and extra_cents=0))
);
create table pms_private.native_cabin_pricing_discount_v2 (
 review_id uuid not null references pms_private.native_cabin_pricing_review_v2(id) on delete cascade,
 starts_at_nights integer not null check(starts_at_nights between 1 and 365),
 discount_bps integer not null check(discount_bps between 1 and 10000),
 basis text not null check(basis in ('lodging_only','lodging_and_extra','pre_tax_subtotal')),
 primary key(review_id,starts_at_nights)
);
create table pms_private.native_cabin_pricing_tax_v2 (
 review_id uuid not null references pms_private.native_cabin_pricing_review_v2(id) on delete cascade,
 code text not null check(code~'^[a-z][a-z0-9_]{0,39}$'),
 label text not null check(length(trim(label)) between 1 and 100),
 rate_bps integer not null check(rate_bps between 1 and 10000),
 on_lodging boolean not null,
 on_extra boolean not null,
 on_cleaning boolean not null,
 check(on_lodging or on_extra or on_cleaning),
 primary key(review_id,code)
);
alter table pms_private.native_cabin_pricing_review_v2 enable row level security;
alter table pms_private.native_cabin_pricing_discount_v2 enable row level security;
alter table pms_private.native_cabin_pricing_tax_v2 enable row level security;
revoke all on pms_private.native_cabin_pricing_review_v2,pms_private.native_cabin_pricing_discount_v2,pms_private.native_cabin_pricing_tax_v2
 from public,anon,authenticated,service_role,horsehead_runtime;

-- Approval is tied to the reviewed parent and child rule values. Editing any
-- price, source, policy or effective range (including a child rate/discount)
-- invalidates the old approval. A separate owner review must explicitly
-- approve again after all edits. Triggers do not create any active plans.
create function pms_private.native_cabin_pricing_parent_changed_v2()
returns trigger language plpgsql set search_path=pg_catalog,pms_private as $$
begin
 if (to_jsonb(new)-array['approved_at','owner_reference']) is distinct from
    (to_jsonb(old)-array['approved_at','owner_reference'])
 then new.approved_at:=null; new.owner_reference:=null; end if;
 return new;
end $$;
create trigger native_cabin_pricing_parent_changed_v2 before update on pms_private.native_cabin_pricing_review_v2
for each row execute function pms_private.native_cabin_pricing_parent_changed_v2();
create function pms_private.native_cabin_pricing_child_changed_v2()
returns trigger language plpgsql set search_path=pg_catalog,pms_private as $$
begin
 if tg_op<>'INSERT' then
  update native_cabin_pricing_review_v2 set approved_at=null,owner_reference=null
  where id=old.review_id and approved_at is not null;
 end if;
 if tg_op<>'DELETE' then
  update native_cabin_pricing_review_v2 set approved_at=null,owner_reference=null
  where id=new.review_id and approved_at is not null;
 end if;
 return null;
end $$;
create trigger native_cabin_pricing_discount_changed_v2 after insert or update or delete on pms_private.native_cabin_pricing_discount_v2
for each row execute function pms_private.native_cabin_pricing_child_changed_v2();
create trigger native_cabin_pricing_tax_changed_v2 after insert or update or delete on pms_private.native_cabin_pricing_tax_v2
for each row execute function pms_private.native_cabin_pricing_child_changed_v2();
revoke execute on function pms_private.native_cabin_pricing_parent_changed_v2(),pms_private.native_cabin_pricing_child_changed_v2()
 from public,anon,authenticated,service_role,horsehead_runtime;

-- Review-only authoritative arithmetic candidate. Deliberately not granted to
-- the app runtime. A later integration must preserve the existing quote's
-- availability checks, atomic hold, accepted-policy binding and exact cents.
-- Every term, tax mode, fee mode and rounding rule must be expressly supplied.
create function pms_private.native_cabin_calculate_review_v2(review uuid,a date,b date,g integer)
returns table(
 nights integer, guests integer,
 lodging_gross_cents bigint, extra_gross_cents bigint, cleaning_gross_cents bigint,
 discount_starts_at_nights integer, discount_bps integer, discount_basis text,
 lodging_discount_cents bigint, extra_discount_cents bigint, cleaning_discount_cents bigint,
 lodging_net_cents bigint, extra_net_cents bigint, cleaning_net_cents bigint,
 subtotal_cents bigint, tax_lines jsonb, tax_cents bigint, total_cents bigint
)
language plpgsql stable security invoker set search_path=pg_catalog,pms_private as $$
declare p native_cabin_pricing_review_v2%rowtype; d native_cabin_pricing_discount_v2%rowtype;
begin
 if review is null or a is null or b is null or g is null or not isfinite(a) or not isfinite(b)
    or b<=a or g<1 or g>30 then return; end if;
 -- Bound the date arithmetic first, before a subtraction can overflow.
 if a<(now() at time zone 'America/Chicago')::date or b>((now() at time zone 'America/Chicago')::date+366)
 then return; end if;
 select * into p from native_cabin_pricing_review_v2 x where x.id=review;
 if not found or not exists(select from resource r where r.id=p.resource_id and r.kind='lodging')
    or p.approved_at is null or p.approved_at>now() or not isfinite(p.approved_at)
    or p.owner_reference is null or length(trim(coalesce(p.policy,'')))<10
    or p.cleaning_cents is null or p.min_nights is null or p.max_nights is null
    or p.extra_mode is null or p.extra_cents is null
    or p.discount_mode is null or p.discount_rounding is null
    or p.tax_mode is null or p.tax_rounding is null
    or p.other_fee_mode is distinct from 'none'
    or a<p.start_date or b>p.end_date
    or b-a not between p.min_nights and p.max_nights or g>p.capacity
 then return; end if;
 if (p.extra_mode='none' and (p.extra_cents<>0 or p.extra_threshold is not null))
    or (p.extra_mode in ('per_night','per_stay') and
       (p.extra_threshold is null or p.extra_threshold>=p.capacity or p.extra_cents<=0))
 then return; end if;
 if (p.discount_mode='none' and exists(select from native_cabin_pricing_discount_v2 x where x.review_id=p.id))
    or (p.discount_mode='highest_threshold_only' and not exists(select from native_cabin_pricing_discount_v2 x where x.review_id=p.id))
    or (p.tax_mode='none' and exists(select from native_cabin_pricing_tax_v2 x where x.review_id=p.id))
    or (p.tax_mode='separate' and not exists(select from native_cabin_pricing_tax_v2 x where x.review_id=p.id))
 then return; end if;
 -- A configured but unreachable tier (e.g. monthly discount and 7-night max)
 -- is not silently interpreted as a live rule. Record it in source evidence;
 -- owner must expressly omit it or change the maximum until both agree.
 if exists(select from native_cabin_pricing_discount_v2 x where x.review_id=p.id and x.starts_at_nights>p.max_nights)
 then return; end if;

 nights:=b-a; guests:=g;
 lodging_gross_cents:=nights::bigint*p.nightly_cents;
 extra_gross_cents:=case p.extra_mode
  when 'per_night' then greatest(0,g-p.extra_threshold)::bigint*p.extra_cents*nights
  when 'per_stay' then greatest(0,g-p.extra_threshold)::bigint*p.extra_cents
  else 0 end;
 cleaning_gross_cents:=p.cleaning_cents;
 select * into d from native_cabin_pricing_discount_v2 x
  where x.review_id=p.id and x.starts_at_nights<=nights order by x.starts_at_nights desc limit 1;
 discount_starts_at_nights:=d.starts_at_nights;
 discount_bps:=coalesce(d.discount_bps,0);
 discount_basis:=d.basis;
 lodging_discount_cents:=round(lodging_gross_cents::numeric*discount_bps/10000)::bigint;
 extra_discount_cents:=case when d.basis in ('lodging_and_extra','pre_tax_subtotal')
  then round(extra_gross_cents::numeric*discount_bps/10000)::bigint else 0 end;
 cleaning_discount_cents:=case when d.basis='pre_tax_subtotal'
  then round(cleaning_gross_cents::numeric*discount_bps/10000)::bigint else 0 end;
 lodging_net_cents:=lodging_gross_cents-lodging_discount_cents;
 extra_net_cents:=extra_gross_cents-extra_discount_cents;
 cleaning_net_cents:=cleaning_gross_cents-cleaning_discount_cents;
 subtotal_cents:=lodging_net_cents+extra_net_cents+cleaning_net_cents;

 -- Each tax is calculated from its explicit discounted components, separately
 -- rounded (half up; all amounts nonnegative), then summed. No tax-on-tax.
 select coalesce(jsonb_agg(jsonb_build_object('code',x.code,'label',x.label,'rate_bps',x.rate_bps,
        'taxable_cents',x.taxable,'tax_cents',x.amount) order by x.code),'[]'::jsonb),
        coalesce(sum(x.amount),0)::bigint into tax_lines,tax_cents
 from (
  select t.code,t.label,t.rate_bps, basis.taxable,
    round(basis.taxable::numeric*t.rate_bps/10000)::bigint amount
  from native_cabin_pricing_tax_v2 t
  cross join lateral(select (case when t.on_lodging then lodging_net_cents else 0 end)+
    (case when t.on_extra then extra_net_cents else 0 end)+
    (case when t.on_cleaning then cleaning_net_cents else 0 end) taxable) basis
  where t.review_id=p.id
 ) x;
 total_cents:=subtotal_cents+tax_cents;
 if total_cents<=0 then return; end if;
 return next;
end $$;
revoke execute on function pms_private.native_cabin_calculate_review_v2(uuid,date,date,integer)
 from public,anon,authenticated,service_role,horsehead_runtime;
commit;
