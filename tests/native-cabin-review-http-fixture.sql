-- Disposable HTTP fixture identity schema only. No staff changes outside this DB.
do $$begin if current_database()<>'native_cabin_http_fixture' then raise exception 'wrong database';end if;end$$;
create table public.venue_staff_users(email text primary key,name text not null,role text not null,enabled boolean not null,session_version integer not null default 1);
create table pms_private.preview_invite(email text primary key,activated_at timestamptz);
insert into public.venue_staff_users(email,name,role,enabled) values
 ('owner@fixture.invalid','Fixture Owner','owner',true),('manager@fixture.invalid','Fixture Manager','manager',true),
 ('staff@fixture.invalid','Fixture Staff','staff',true),('disabled@fixture.invalid','Fixture Disabled','owner',false);
