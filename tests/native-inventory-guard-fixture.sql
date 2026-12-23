-- Disposable-only minimal interfaces for production supplemental inventory.
do $$begin if not exists(select from pg_roles where rolname='horsehead_runtime') then create role horsehead_runtime; end if;end$$;
create table pms_private.lodge_busy(resource_id text,provider text,uid text,first_day date,last_day date);
create table pms_private.lodge_feeds(resource_id text,provider text,url text,checked_at timestamptz,problem boolean not null default false);
create table pms_private.desk_closed(resource_id text,arrival date,departure date);
create table pms_private.rehearsal_block(resource_id text,arrival date,departure date,released_at timestamptz);
create table pms_private.lodge_agenda(starts_at timestamptz,ends_at timestamptz);
create table public.venue_event_windows(resources text[],state text,starts_at timestamptz,ends_at timestamptz,expires_at timestamptz);
-- Match the protected production interfaces even in the isolated fixture.
alter table pms_private.lodge_busy enable row level security;
alter table pms_private.lodge_feeds enable row level security;
alter table pms_private.desk_closed enable row level security;
alter table pms_private.rehearsal_block enable row level security;
alter table pms_private.lodge_agenda enable row level security;
alter table public.venue_event_windows enable row level security;
revoke all on pms_private.lodge_busy,pms_private.lodge_feeds,pms_private.desk_closed,
  pms_private.rehearsal_block,pms_private.lodge_agenda,public.venue_event_windows from public;
