-- Disposable integration-test schema. Reflects the shadow intake tables; no live data.
do $$begin if current_database() not in ('venue_fixture','horsehead_http_fixture') then raise exception 'Disposable Outlook fixture database required'; end if; end$$;
create schema if not exists pms_private;
create table if not exists pms_private.desk_reply_cursor(
  thread text not null,
  checked_at timestamp with time zone not null,
  PRIMARY KEY (thread)
);
create table if not exists pms_private.outlook_capture(
  external_id text not null,
  folder text not null,
  source text not null,
  received_at timestamp with time zone not null,
  subject text not null,
  reply_address text,
  decision text not null,
  draft text,
  recorded_at timestamp with time zone default now(),
  thread_id text,
  internet_id text,
  thread_checked timestamp with time zone,
  thread_stop text,
  review_topic text,
  PRIMARY KEY (external_id)
);
create table if not exists pms_private.outlook_history(
  message_id text not null,
  folder text not null,
  thread_id text,
  internet_id text,
  received_at timestamp with time zone not null,
  sender text,
  subject text,
  body_text text,
  has_attachments boolean,
  archived_at timestamp with time zone not null default now(),
  outbound_allowed boolean not null default false,
  CHECK ((NOT outbound_allowed)),
  PRIMARY KEY (message_id)
);
create table if not exists pms_private.outlook_history_cursor(
  folder text not null,
  before_at timestamp with time zone not null,
  PRIMARY KEY (folder)
);
create table if not exists pms_private.outlook_run(
  id uuid not null default gen_random_uuid(),
  started_at timestamp with time zone default clock_timestamp(),
  origin text not null,
  outcome text not null default 'running'::text,
  finished_at timestamp with time zone,
  imported integer,
  busy integer,
  PRIMARY KEY (id)
);
create table if not exists pms_private.outlook_window(
  external_id text not null,
  starts_at timestamp with time zone not null,
  ends_at timestamp with time zone not null,
  state text not null,
  seen_at timestamp with time zone not null,
  tour_key text,
  CHECK ((ends_at > starts_at)),
  PRIMARY KEY (external_id, starts_at, ends_at),
  CHECK ((state = ANY (ARRAY['busy'::text, 'missing'::text, 'moved'::text])))
);
create or replace view pms_private.desk_threads as
 SELECT DISTINCT thread_id AS thread,
    max(received_at) AS last_seen
   FROM ( SELECT outlook_history.thread_id,
            outlook_history.received_at
           FROM pms_private.outlook_history
        UNION ALL
         SELECT outlook_capture.thread_id,
            outlook_capture.received_at
           FROM pms_private.outlook_capture) t
  WHERE NULLIF(thread_id, ''::text) IS NOT NULL
  GROUP BY thread_id;

