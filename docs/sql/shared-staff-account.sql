-- Prepared following owner approval of the separate shared staff login.
-- No credential is seeded or sent; owner sets a new password through staff setup.
begin;
do $$begin
 if exists(select 1 from public.venue_staff_users where email='staff@horseheadlakelodge.com' and (role<>'staff' or name<>'General staff')) then
  raise exception 'Existing identity at requested shared login; review without overwriting';
 end if;
end$$;
insert into public.venue_staff_users(email,name,role,password_hash,enabled)
 values('staff@horseheadlakelodge.com','General staff','staff','pending',false) on conflict(email) do nothing;
insert into pms_private.preview_invite(email) values('staff@horseheadlakelodge.com') on conflict(email) do nothing;
update public.venue_staff_users
 set enabled=false,session_version=session_version+1
 where email='olivia@horseheadlakelodge.com' and (enabled or exists(select 1 from pms_private.preview_invite i where i.email=venue_staff_users.email and (i.activated_at is not null or i.digest is not null)));
update pms_private.preview_invite set digest=null,expires_at=null,activated_at=null where email='olivia@horseheadlakelodge.com';
insert into public.venue_staff_audit(actor,action)
 select 'migration','Prepared shared staff login; retired individual Olivia access without deleting historical identity'
 where not exists(select 1 from public.venue_staff_audit where actor='migration' and action='Prepared shared staff login; retired individual Olivia access without deleting historical identity');
commit;
