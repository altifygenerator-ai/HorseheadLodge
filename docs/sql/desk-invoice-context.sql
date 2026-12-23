-- Private, staff-entered draft context only; never post or mark a contract accepted.
begin;
alter table pms_private.desk_drafts add column if not exists event_window_id uuid references public.venue_event_windows(id);
alter table pms_private.desk_drafts add column if not exists reservation_link_id uuid references pms_private.reservation(id);
alter table pms_private.desk_drafts add column if not exists payment_milestone text;
alter table pms_private.desk_drafts add column if not exists contract_review_ref text;
alter table pms_private.desk_drafts add column if not exists contract_reviewed_at timestamptz;
alter table pms_private.desk_drafts add constraint desk_invoice_context_one check (
 num_nonnulls(event_window_id,reservation_link_id)<=1 and
 (payment_milestone is null or payment_milestone in ('deposit','second_deposit','balance','full','other')) and
 (contract_review_ref is null or length(trim(contract_review_ref)) between 1 and 200) and
 (contract_reviewed_at is null or (contract_review_ref is not null and payment_milestone is not null and num_nonnulls(event_window_id,reservation_link_id)=1)) and
 (num_nonnulls(event_window_id,reservation_link_id)=0 or payment_milestone is not null)
);
commit;
