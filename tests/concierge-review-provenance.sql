-- Run on isolated test database only.
begin;
insert into pms_private.outlook_history(message_id,folder,sender,received_at)
values ('fixture-sent','sentitems','someone@horseheadlakelodge.com',now()),
       ('fixture-form','website','form@horseheadlakelodge.com',now()),
       ('fixture-relay','WeddingPro','lead@member.theknot.com',now()),
       ('fixture-guest','website','guest@example.invalid',now()),
       ('fixture-unknown','website',null,now());
insert into pms_private.contact_suppression(normalized_destination,channel,reason)
values ('guest@example.invalid','email','test fixture');
set local role horsehead_runtime;
do $$ begin
 if (select provenance from pms_private.desk_concierge_provenance where mid='fixture-sent')<>'sent' then raise exception 'sent classification';end if;
 if (select provenance from pms_private.desk_concierge_provenance where mid='fixture-form')<>'internal_or_form' then raise exception 'form classification';end if;
 if (select provenance from pms_private.desk_concierge_provenance where mid='fixture-relay')<>'provider_notice' then raise exception 'provider classification';end if;
 if not (select suppressed and provenance='external_unverified' from pms_private.desk_concierge_provenance where mid='fixture-guest') then raise exception 'suppression classification';end if;
 if (select provenance from pms_private.desk_concierge_provenance where mid='fixture-unknown')<>'unknown' then raise exception 'unknown classification';end if;
 if has_column_privilege('horsehead_runtime','pms_private.outlook_history','sender','select') then raise exception 'raw sender access';end if;
 if has_table_privilege('anon','pms_private.desk_concierge_provenance','select') or has_table_privilege('authenticated','pms_private.desk_concierge_provenance','select') then raise exception 'public classification access';end if;
 if has_table_privilege('horsehead_runtime','pms_private.desk_concierge_provenance','insert') then raise exception 'write access';end if;
end $$;
rollback;
