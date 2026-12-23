begin;
insert into public.venue_staff_users values ('owner@fixture.invalid','owner',true),('staff@fixture.invalid','staff',true),('disabled@fixture.invalid','owner',false);
insert into pms_private.resource(id,name,kind,active) values('owner-rate-fixture','Owner rate fixture','lodging',false);
do $$begin
 begin perform pms_private.native_cabin_draft_save('staff@fixture.invalid','owner-rate-fixture','2030-01-01','2030-01-03',9500,null,4,null,null,null,null,null,null,'fixture',false);
 raise exception 'staff bypass'; exception when insufficient_privilege then null;end;
 begin perform pms_private.native_cabin_draft_save('disabled@fixture.invalid','owner-rate-fixture','2030-01-01','2030-01-03',9500,null,4,null,null,null,null,null,null,'fixture',false);
 raise exception 'disabled bypass'; exception when insufficient_privilege then null;end;
 perform pms_private.native_cabin_draft_save('owner@fixture.invalid','owner-rate-fixture','2030-01-01','2030-01-03',9500,null,4,null,null,null,null,null,null,'fixture',false);
 if (select count(*) from pms_private.native_cabin_draft_list('owner@fixture.invalid'))<>1 or exists(select from pms_private.native_cabin_draft_list('staff@fixture.invalid')) then raise exception 'draft visibility';end if;
 begin perform pms_private.native_cabin_draft_save('owner@fixture.invalid','owner-rate-fixture','2030-01-01','2030-01-03',9500,null,4,null,null,null,null,null,null,'fixture',true);
 raise exception 'unknown terms verified';exception when invalid_parameter_value then null;end;
 perform pms_private.native_cabin_draft_save('owner@fixture.invalid','owner-rate-fixture','2030-01-01','2030-01-03',9500,3000,4,1025,true,1,7,'Fixture approved cancellation policy','No extras','fixture',true);
 if (select count(*) from pms_private.native_cabin_draft_list('owner@fixture.invalid') where owner_verified_at is not null)<>1 then raise exception 'verified timestamp absent';end if;
 if exists(select from pms_private.native_cabin_rate_plan where resource_id='owner-rate-fixture') or exists(select from pms_private.resource where id='owner-rate-fixture' and active) then raise exception 'pricing unexpectedly activated';end if;
end $$;
rollback;
