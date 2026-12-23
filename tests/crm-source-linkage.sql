-- Run after two applications of the source-linkage migration in fixture.
do $$declare same_profile uuid; begin
 if (select count(*) from pms_private.crm_customer_source)<>10 then raise exception 'incorrect source mapping count'; end if;
 if (select count(*) from pms_private.customer)<>8 then raise exception 'incorrect provisional profile count'; end if;
 select customer_id into same_profile from pms_private.crm_customer_source where source_kind='venuex_lead' and source_id='lead-1';
 if (select count(*) from pms_private.crm_customer_source where customer_id=same_profile and evidence='corroborated')<>3 then raise exception 'exact triple evidence was not consolidated'; end if;
 if (select count(distinct customer_id) from pms_private.crm_customer_source where source_id like 'shared-%')<>2 then raise exception 'shared contact conflict merged'; end if;
 if (select count(distinct customer_id) from pms_private.crm_customer_source where source_id like 'relay-%')<>2 then raise exception 'relay contact merged'; end if;
 if (select count(distinct customer_id) from pms_private.crm_customer_source where source_id like 'missing-%')<>2 then raise exception 'missing data made identity claim'; end if;
 if exists(select 1 from pms_private.crm_customer_source where source_id='outbound-source') then raise exception 'unexpected source import'; end if;
 if exists(select 1 from pms_private.customer where id<>'00000000-0000-0000-0000-000000000901' and (email is not null or phone is not null)) then raise exception 'historical contact copied into live sending fields'; end if;
 if (select email from pms_private.customer where id='00000000-0000-0000-0000-000000000901')<>'existing@example.invalid' then raise exception 'existing profile rewritten'; end if;
 if (select customer_id from pms_private.reservation where external_id='stay-1')<>same_profile then raise exception 'exact imported stay missing profile'; end if;
 if (select customer_id from pms_private.reservation where external_id='stay-2')<>'00000000-0000-0000-0000-000000000901'::uuid then raise exception 'existing stay profile overwritten'; end if;
 if exists(select 1 from pms_private.reservation where external_id in ('stay-mismatch','block-1') and customer_id is not null) then raise exception 'disputed or block identity linked'; end if;
 if (select count(*) from pms_private.inquiry where source_account='venuex_review' and customer_id is not null and automation_mode='off' and stage='review')<>8 then raise exception 'historical inquiries missing'; end if;
 if (select count(*) from pms_private.inquiry where source_account='outlook_review' and customer_id is null and automation_mode='off' and stage='review')<>2 then raise exception 'captured messages not isolated review'; end if;
 if (select count(*) from pms_private.tour where source='venuex_review' and status='review')<>3 then raise exception 'historical tour record missing'; end if;
 if (select customer_id from pms_private.tour where external_id='tour-1')<>same_profile then raise exception 'corroborated tour did not link'; end if;
 if exists(select 1 from pms_private.tour where external_id in ('tour-2','tour-3') and customer_id is not null) then raise exception 'ambiguous tour linked'; end if;
 if (select count(*) from pms_private.audit_event where action='crm_source_reconciliation')<>1 then raise exception 'audit replay duplicated'; end if;
 if has_table_privilege('anon','pms_private.crm_customer_source','select') or has_table_privilege('authenticated','pms_private.crm_customer_source','select')
  or has_function_privilege('anon','pms_private.crm_capture_review()','execute') then raise exception 'public customer map access'; end if;
end$$;

-- Actual intake insert/duplicate replay and staff tour write as restricted role.
set role horsehead_runtime;
insert into pms_private.outlook_capture values('capture-3','eventective','2026-12-23 13:00Z',null);
insert into pms_private.outlook_capture values('capture-3','eventective','2026-12-23 13:00Z',null) on conflict do nothing;
insert into public.venue_leads values ('00000000-0000-0000-0000-000000000201','Example Native','staff','2026-12-23 13:01Z');
insert into public.venue_tours values ('00000000-0000-0000-0000-000000000202','00000000-0000-0000-0000-000000000201','2026-12-24 14:00Z','2026-12-24 15:00Z','scheduled');
update public.venue_tours set status='canceled' where id='00000000-0000-0000-0000-000000000202';
reset role;
do $$declare profile uuid; begin
 if (select count(*) from pms_private.inquiry where external_id='capture-3' and customer_id is null and automation_mode='off')<>1 then raise exception 'new capture review replay'; end if;
 select customer_id into profile from pms_private.crm_customer_source where source_kind='venue_lead' and source_id='00000000-0000-0000-0000-000000000201';
 if profile is null then raise exception 'native lead mirror failed'; end if;
 if (select count(*) from pms_private.inquiry where customer_id=profile and source_account='venue_native' and automation_mode='off')<>1 then raise exception 'native inquiry mirror failed'; end if;
 if (select count(*) from pms_private.tour where customer_id=profile and source='venue_native' and status='canceled')<>1 then raise exception 'native tour state mirror failed'; end if;
end$$;
