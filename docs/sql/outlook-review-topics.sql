alter table pms_private.outlook_capture add column if not exists review_topic text;
create index if not exists outlook_capture_thread on pms_private.outlook_capture(thread_id);
create index if not exists outlook_capture_received on pms_private.outlook_capture(received_at desc);
create index if not exists outlook_capture_reply on pms_private.outlook_capture(reply_address);