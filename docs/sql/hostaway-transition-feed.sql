-- Allow temporary read-only Hostaway source alongside existing channel rows.
-- No links, tokens, guest data or reservations are included in source control.
-- Provision only separately verified current pinned Hostaway iCal URLs, then
-- populate the existing lodge_busy table through the read-only refresh parser.
begin;
alter table pms_private.lodge_feeds drop constraint lodge_feeds_provider_check;
alter table pms_private.lodge_feeds add constraint lodge_feeds_provider_check
 check(provider in ('Airbnb','Vrbo','Find A Place','Hostaway'));
commit;
