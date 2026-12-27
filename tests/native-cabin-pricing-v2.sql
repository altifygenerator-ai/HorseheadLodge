-- Source-shaped synthetic fixtures, not live quotes, imports or approval records.
begin;
set local search_path=pms_private,public;
do $$
declare d date:=(now() at time zone 'America/Chicago')::date;
 g1 uuid; lodge uuid; q record; no_terms uuid; w uuid; sealed uuid;
begin
 insert into resource(id,name,kind,active) values
 ('pricing-v2-glamp','Synthetic glamping','lodging',false),
 ('pricing-v2-lodge','Synthetic lodge','lodging',false),
 ('pricing-v2-waterfall','Synthetic waterfall','lodging',false);
 insert into native_cabin_pricing_review_v2(resource_id,start_date,end_date,nightly_cents,cleaning_cents,capacity,min_nights,max_nights,
  extra_mode,extra_cents,discount_mode,discount_rounding,tax_mode,tax_rounding,other_fee_mode,policy,source_reference,owner_reference,approved_at)
 values('pricing-v2-glamp',d,d+366,14800,4000,4,1,365,'none',0,'highest_threshold_only','per_component_half_up','separate','each_tax_half_up',
  'none','Synthetic fixture terms','fixture source','fixture approval',now()-interval '1 minute') returning id into g1;
 insert into native_cabin_pricing_discount_v2 values(g1,7,2100,'lodging_only'),(g1,30,2500,'lodging_only');
 insert into native_cabin_pricing_tax_v2 values(g1,'lodging','Lodging test',200,true,true,true),(g1,'sales','Sales test',850,true,true,true);
 if exists(select from native_cabin_calculate_review_v2(g1,d,d+2,2)) or (select approved_at is not null from native_cabin_pricing_review_v2 where id=g1) then raise exception 'Edit retained stale approval';end if;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=g1;
 select * into q from native_cabin_calculate_review_v2(g1,d,d+8,4);
 if not found or q.lodging_gross_cents<>118400 or q.lodging_discount_cents<>24864 or q.subtotal_cents<>97536
  or q.tax_cents<>10242 or q.total_cents<>107778 or q.discount_starts_at_nights<>7
  or q.tax_lines<>jsonb_build_array(
    jsonb_build_object('code','lodging','label','Lodging test','rate_bps',200,'taxable_cents',97536,'tax_cents',1951),
    jsonb_build_object('code','sales','label','Sales test','rate_bps',850,'taxable_cents',97536,'tax_cents',8291))
 then raise exception 'Separate tax rounding and discount parity failed: %',q;end if;
 select * into q from native_cabin_calculate_review_v2(g1,d,d+6,2);
 if not found or q.discount_bps<>0 or q.discount_starts_at_nights is not null or q.lodging_discount_cents<>0 then raise exception 'Early weekly discount';end if;
 select * into q from native_cabin_calculate_review_v2(g1,d,d+28,2);
 if not found or q.discount_starts_at_nights<>7 or q.discount_bps<>2100 then raise exception 'Incorrect 28-night discount';end if;
 select * into q from native_cabin_calculate_review_v2(g1,d,d+30,2);
 if not found or q.discount_starts_at_nights<>30 or q.discount_bps<>2500 or q.lodging_discount_cents<>111000 then raise exception 'Monthly discount not highest threshold only';end if;
 if not exists(select from native_cabin_calculate_review_v2(g1,d,d+365,4))
  or exists(select from native_cabin_calculate_review_v2(g1,d,d+366,4))
  or exists(select from native_cabin_calculate_review_v2(g1,d,d+7,5))
  or exists(select from native_cabin_calculate_review_v2(g1,d-1,d+1,1))
  or exists(select from native_cabin_calculate_review_v2(g1,d,d,1))
  or exists(select from native_cabin_calculate_review_v2(g1,d,'infinity'::date,1))
  or exists(select from native_cabin_calculate_review_v2(g1,d,d+1,null))
 then raise exception '365-night, capacity, date and invalid input guards failed';end if;

 insert into native_cabin_pricing_review_v2(resource_id,start_date,end_date,nightly_cents,cleaning_cents,capacity,min_nights,max_nights,extra_mode,extra_threshold,extra_cents,
  discount_mode,discount_rounding,tax_mode,tax_rounding,other_fee_mode,policy,source_reference,owner_reference,approved_at)
 values('pricing-v2-lodge',d,d+20,29500,12500,12,2,7,'per_night',8,2000,'highest_threshold_only','per_component_half_up','separate','each_tax_half_up',
  'none','Synthetic fixture terms','fixture source','fixture approval',now()-interval '1 minute') returning id into lodge;
 insert into native_cabin_pricing_discount_v2 values(lodge,7,500,'lodging_only');
 insert into native_cabin_pricing_tax_v2 values(lodge,'lodging','Lodging test',200,true,true,true),(lodge,'sales','Sales test',850,true,true,true);
 if exists(select from native_cabin_calculate_review_v2(lodge,d,d+2,2)) then raise exception 'Edit retained stale approval';end if;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=lodge;
 select * into q from native_cabin_calculate_review_v2(lodge,d,d+2,8);
 if not found or q.extra_gross_cents<>0 or q.total_cents<>79008 then raise exception 'Threshold or tax mismatch: %',q;end if;
 select * into q from native_cabin_calculate_review_v2(lodge,d,d+2,10);
 if not found or q.extra_gross_cents<>8000 or q.total_cents<>87848 then raise exception 'Per-night extra guest wrong: %',q;end if;
 update native_cabin_pricing_review_v2 set extra_mode='per_stay' where id=lodge;
 if exists(select from native_cabin_calculate_review_v2(lodge,d,d+2,2)) then raise exception 'Edit retained stale approval';end if;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=lodge;
 select * into q from native_cabin_calculate_review_v2(lodge,d,d+2,10);
 if not found or q.extra_gross_cents<>4000 then raise exception 'Per-stay extra guest wrong';end if;
 -- Alternate explicit discount bases: lodging + extra, and full pretax subtotal.
 update native_cabin_pricing_discount_v2 set basis='lodging_and_extra' where review_id=lodge;
 if exists(select from native_cabin_calculate_review_v2(lodge,d,d+2,2)) then raise exception 'Edit retained stale approval';end if;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=lodge;
 select * into q from native_cabin_calculate_review_v2(lodge,d,d+7,10);
 if not found or q.lodging_discount_cents<>10325 or q.extra_discount_cents<>200 or q.cleaning_discount_cents<>0 then raise exception 'Discount basis wrong';end if;
 update native_cabin_pricing_discount_v2 set basis='pre_tax_subtotal' where review_id=lodge;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=lodge;
 select * into q from native_cabin_calculate_review_v2(lodge,d,d+7,10);
 if not found or q.cleaning_discount_cents<>625 then raise exception 'Subtotal discount basis wrong';end if;
 update native_cabin_pricing_tax_v2 set on_extra=false,on_cleaning=false where review_id=lodge and code='lodging';
 if exists(select from native_cabin_calculate_review_v2(lodge,d,d+2,2)) then raise exception 'Edit retained stale approval';end if;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=lodge;
 select * into q from native_cabin_calculate_review_v2(lodge,d,d+2,10);
 if not found or (select (x->>'taxable_cents')::bigint from jsonb_array_elements(q.tax_lines) x where x->>'code'='lodging')<>59000
 then raise exception 'Per-tax base selection failed';end if;
 if exists(select from native_cabin_calculate_review_v2(lodge,d,d+1,10))
  or exists(select from native_cabin_calculate_review_v2(lodge,d,d+8,10))
  or exists(select from native_cabin_calculate_review_v2(lodge,d,d+2,13))
  or not exists(select from native_cabin_calculate_review_v2(lodge,d+18,d+20,10))
  or exists(select from native_cabin_calculate_review_v2(lodge,d+18,d+21,10))
 then raise exception 'Minimum, capacity or exclusive date coverage guard failed';end if;
 insert into native_cabin_pricing_discount_v2 values(lodge,30,1000,'lodging_only');
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=lodge;
 if exists(select from native_cabin_calculate_review_v2(lodge,d,d+2,10)) then raise exception 'Contradictory max stay/monthly tier accepted';end if;
 delete from native_cabin_pricing_discount_v2 where review_id=lodge and starts_at_nights=30;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=lodge;

 insert into native_cabin_pricing_review_v2(resource_id,start_date,end_date,nightly_cents,cleaning_cents,capacity,min_nights,max_nights,extra_mode,extra_cents,
  discount_mode,discount_rounding,tax_mode,tax_rounding,other_fee_mode,policy,source_reference,owner_reference,approved_at)
 values('pricing-v2-waterfall',d,d+31,14900,3500,2,2,30,'none',0,'none','per_component_half_up','separate','each_tax_half_up',
  'none','Synthetic fixture terms','fixture source','fixture approval',now()-interval '1 minute') returning id into w;
 if exists(select from native_cabin_calculate_review_v2(w,d,d+2,2)) then raise exception 'Missing tax lines accepted';end if;
 insert into native_cabin_pricing_tax_v2 values(w,'lodging','Lodging test',200,true,true,true),(w,'sales','Sales test',850,true,true,true);
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=w;
 select * into q from native_cabin_calculate_review_v2(w,d,d+2,2);
 if not found or q.subtotal_cents<>33300 or q.tax_cents<>3497 or q.total_cents<>36797 then raise exception 'Waterfall test math failed';end if;
 update native_cabin_pricing_review_v2 set other_fee_mode='unsupported' where id=w;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=w;
 if exists(select from native_cabin_calculate_review_v2(w,d,d+2,2)) then raise exception 'Unsupported fee accepted';end if;
 update native_cabin_pricing_review_v2 set other_fee_mode='none',tax_mode='none' where id=w;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=w;
 if exists(select from native_cabin_calculate_review_v2(w,d,d+2,2)) then raise exception 'Tax-mode mismatch accepted';end if;
 delete from native_cabin_pricing_tax_v2 where review_id=w;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=w;
 select * into q from native_cabin_calculate_review_v2(w,d,d+2,2);
 if not found or q.tax_cents<>0 or q.tax_lines<>'[]'::jsonb or q.total_cents<>33300 then raise exception 'Explicit zero-tax configuration failed';end if;

 -- Incomplete drafts and unapproved/invalid configuration always fail closed.
 insert into native_cabin_pricing_review_v2(resource_id,start_date,end_date,nightly_cents,capacity,source_reference)
 values('pricing-v2-waterfall',d,d+31,14900,2,'observed source only') returning id into no_terms;
 if exists(select from native_cabin_calculate_review_v2(no_terms,d,d+2,2)) then raise exception 'Unapproved draft calculated';end if;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now() where id=no_terms;
 if exists(select from native_cabin_calculate_review_v2(no_terms,d,d+2,2)) then raise exception 'Incomplete approval calculated';end if;
 update native_cabin_pricing_review_v2 set approved_at=now()+interval '1 day' where id=w;
 if exists(select from native_cabin_calculate_review_v2(w,d,d+2,2)) then raise exception 'Future approval accepted';end if;
 update native_cabin_pricing_review_v2 set approved_at=now()-interval '1 minute',extra_mode='per_night',extra_cents=2000 where id=w;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=w;
 if exists(select from native_cabin_calculate_review_v2(w,d,d+2,2)) then raise exception 'Missing extra threshold accepted';end if;
 update native_cabin_pricing_review_v2 set extra_mode='none',extra_cents=0,discount_mode='highest_threshold_only' where id=w;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=w;
 if exists(select from native_cabin_calculate_review_v2(w,d,d+2,2)) then raise exception 'Missing discount rule accepted';end if;
 update native_cabin_pricing_review_v2 set discount_mode='none',policy=null where id=w;
 update native_cabin_pricing_review_v2 set owner_reference='fixture approval',approved_at=now()-interval '1 minute' where id=w;
 if exists(select from native_cabin_calculate_review_v2(w,d,d+2,2)) then raise exception 'Missing policy accepted';end if;
 if exists(select from native_cabin_calculate_review_v2(gen_random_uuid(),d,d+2,2)) then raise exception 'Unknown review calculated';end if;

 -- This isolated review cannot authorize any actual native checkout and is not
 -- readable or executable by the existing app, guest or API roles.
 if exists(select from native_cabin_rate_plan where resource_id in ('pricing-v2-glamp','pricing-v2-lodge','pricing-v2-waterfall'))
  or exists(select from native_cabin_checkout c join native_cabin_rate_plan p on p.id=c.rate_id where p.resource_id like 'pricing-v2-%')
  or exists(select from native_cabin_quote('pricing-v2-glamp',d,d+2,2))
  or has_table_privilege('horsehead_runtime','pms_private.native_cabin_pricing_review_v2','SELECT')
  or has_table_privilege('horsehead_runtime','pms_private.native_cabin_pricing_review_v2','INSERT')
  or has_function_privilege('horsehead_runtime','pms_private.native_cabin_calculate_review_v2(uuid,date,date,integer)','EXECUTE')
  or has_function_privilege('anon','pms_private.native_cabin_calculate_review_v2(uuid,date,date,integer)','EXECUTE')
  or has_function_privilege('authenticated','pms_private.native_cabin_calculate_review_v2(uuid,date,date,integer)','EXECUTE')
  or has_function_privilege('service_role','pms_private.native_cabin_calculate_review_v2(uuid,date,date,integer)','EXECUTE')
 then raise exception 'Review isolation failed';end if;
end $$;
rollback;
