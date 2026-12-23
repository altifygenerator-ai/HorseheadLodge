-- Disposable source interfaces and fictional records only.
do $$begin
  if not exists(select 1 from pg_roles where rolname='horsehead_runtime') then create role horsehead_runtime; end if;
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end$$;
create table public.venue_legacy_leads(
 legacy_key text primary key,name text,email text,phone_raw text,email_is_marketplace_relay boolean not null default false,
 source_raw text,inquiry_date date,outbound_allowed boolean not null default false
);
create table public.venue_legacy_tours(legacy_key text primary key,name text,email text,phone_raw text,starts_at timestamptz,ends_at timestamptz);
create table public.venue_leads(id uuid primary key,name text,first_source text,received_at timestamptz);
create table public.venue_tours(id uuid primary key,lead_id uuid references public.venue_leads(id),starts_at timestamptz,ends_at timestamptz,status text);
create table pms_private.desk_stays(reservation_id text primary key,arrival text,departure text,channel text);
create table pms_private.lodge_stay_guest(stay_id text primary key,guest text);
create table pms_private.ha_archive(id text primary key,guest text,email text,phone text,arrival date,departure date,channel text,outbound_allowed boolean not null default false);
create table pms_private.outlook_capture(external_id text primary key,source text,received_at timestamptz,reply_address text);
alter table pms_private.ha_archive enable row level security;
alter table pms_private.desk_stays enable row level security;
alter table pms_private.lodge_stay_guest enable row level security;
alter table pms_private.outlook_capture enable row level security;
alter table public.venue_legacy_leads enable row level security;
alter table public.venue_legacy_tours enable row level security;
alter table public.venue_leads enable row level security;
alter table public.venue_tours enable row level security;
grant usage on schema pms_private to horsehead_runtime;
grant select,insert,update on pms_private.customer,pms_private.inquiry,pms_private.lead_source,pms_private.tour,pms_private.outlook_capture,public.venue_leads,public.venue_tours to horsehead_runtime;
create policy crm_fixture_runtime on pms_private.customer to horsehead_runtime using(true) with check(true);
create policy crm_fixture_runtime on pms_private.inquiry to horsehead_runtime using(true) with check(true);
create policy crm_fixture_runtime on pms_private.lead_source to horsehead_runtime using(true) with check(true);
create policy crm_fixture_runtime on pms_private.tour to horsehead_runtime using(true) with check(true);
create policy crm_fixture_runtime on pms_private.outlook_capture to horsehead_runtime using(true) with check(true);
create policy crm_fixture_runtime on public.venue_leads to horsehead_runtime using(true) with check(true);
create policy crm_fixture_runtime on public.venue_tours to horsehead_runtime using(true) with check(true);

insert into public.venue_legacy_leads values
 ('lead-1','Example One','one@example.invalid','4795550123',false,'Website Form','2026-01-01',false),
 ('lead-2','example one','one@example.invalid','(479) 555-0123',false,'Public Calendar','2026-01-02',false),
 ('shared-1','Person A','shared@example.invalid','4795550124',false,'Website Form','2026-01-01',false),
 ('shared-2','Person B','shared@example.invalid','4795550124',false,'Website Form','2026-01-01',false),
 ('relay-1','Example Relay','reply@example.invalid','4795550125',true,'The Knot','2026-01-01',false),
 ('relay-2','Example Relay','reply@example.invalid','4795550125',true,'The Knot','2026-01-01',false),
 ('missing-1','Example Missing','missing@example.invalid',null,false,'Website Form','2026-01-01',false),
 ('missing-2','Example Missing','missing@example.invalid','4795550126',false,'Website Form','2026-01-01',false),
 ('outbound-source','Forbidden source','forbidden@example.invalid','4795550127',false,'Website Form','2026-01-01',true);
insert into pms_private.customer(id,name,email) values('00000000-0000-0000-0000-000000000901','Existing profile','existing@example.invalid');
insert into pms_private.reservation(id,customer_id,kind,state,source,source_account,external_id) values
 ('00000000-0000-0000-0000-000000000101',null,'external','confirmed','hostaway','horsehead-dec18','stay-1'),
 ('00000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-000000000901','external','confirmed','hostaway','horsehead-dec18','stay-2'),
 ('00000000-0000-0000-0000-000000000103',null,'external','confirmed','hostaway','horsehead-dec18','stay-mismatch'),
 ('00000000-0000-0000-0000-000000000104',null,'external','confirmed','hostaway_block','horsehead-dec18','block-1');
insert into pms_private.desk_stays values
 ('stay-1','2026-12-23','2026-12-25','direct'),('stay-2','2026-12-23','2026-12-25','direct'),
 ('stay-mismatch','2026-12-23','2026-12-25','direct'),('block-1','2026-12-23','2026-12-25','direct');
insert into pms_private.lodge_stay_guest values ('stay-1','Example One'),('stay-2','Example Two'),('stay-mismatch','Wrong label'),('block-1','Block label');
insert into pms_private.ha_archive values
 ('stay-1','Example One','one@example.invalid','4795550123','2026-12-23','2026-12-25','direct',false),
 ('stay-2','Example Two',null,null,'2026-12-23','2026-12-25','direct',false),
 ('stay-mismatch','Wrong label',null,null,'2026-12-22','2026-12-25','direct',false),
 ('block-1','Block label',null,null,'2026-12-23','2026-12-25','direct',false);
insert into public.venue_legacy_tours values
 ('tour-1','Example One','one@example.invalid','4795550123','2026-12-24 16:00Z','2026-12-24 17:00Z'),
 ('tour-2','Person A','shared@example.invalid','4795550124','2026-12-25 16:00Z','2026-12-25 17:00Z'),
 ('tour-3','Example Relay','reply@example.invalid','4795550125','2026-12-26 16:00Z','2026-12-26 17:00Z');
insert into pms_private.outlook_capture values ('capture-1','website','2026-12-22 12:00Z',null),
 ('capture-2','weddingwire','2026-12-22 12:01Z','one@example.invalid');
