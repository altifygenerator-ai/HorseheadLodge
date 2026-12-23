-- A classification only. Domain/folder can indicate a relay or a sent item,
-- but cannot establish whether an employee or automation wrote a message.
create or replace view pms_private.desk_concierge_provenance
with (security_barrier=true) as
select h.message_id as mid,
 case
  when lower(h.folder)='sentitems' then 'sent'
  when lower(h.sender) ~ '@horseheadlakelodge[.]com$' then 'internal_or_form'
  when lower(h.sender) ~ '@([^@]+[.])?(eventective[.]com|weddingpro[.]com|theknot[.]com|weddingwire[.]com|venuex[.]com|zola[.]com)$'
    or lower(h.sender) ~ '^(no-?reply|do-?not-?reply|mailer-daemon)@' then 'provider_notice'
  when h.sender ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then 'external_unverified'
  else 'unknown'
 end as provenance,
 (exists(select 1 from pms_private.contact_suppression s where s.channel='email' and lower(s.normalized_destination)=lower(h.sender))
  or exists(select 1 from public.venue_leads l where lower(l.email)=lower(h.sender) and l.opted_out)) as suppressed
from pms_private.outlook_history h;
revoke all on pms_private.desk_concierge_provenance from public,anon,authenticated;
grant select on pms_private.desk_concierge_provenance to horsehead_runtime;
