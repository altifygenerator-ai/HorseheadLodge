-- All synthetic fixtures, rollback at end. No live data or credentials.
begin;
set local search_path=pms_private,pg_catalog;
do $$
declare
  staff uuid; lead uuid; batch uuid; cust uuid; booking uuid;
begin
  insert into staff_member(auth_subject,display_name,role) values(gen_random_uuid(),'Fixture','staff') returning id into staff;
  if (select active from staff_member where id=staff) then raise exception 'Staff must start disabled'; end if;
  insert into staff_permission values(staff,'tasks.write',true);
  insert into lead_source(name) values('Fixture source') returning id into lead;
  begin
    update lead_source set enabled=true where id=lead;
    raise exception 'Unverified source enabled';
  exception when check_violation then null; end;
  insert into migration_batch(provider,account_id,snapshot_key,snapshot_hash,captured_at)
    values('fixture','test','snapshot','hash',now()) returning id into batch;
  insert into migration_record(batch_id,source_row_key,record_type,fingerprint,archive_key)
    values(batch,'row1','lead','hash','protected-fixture');
  begin
    insert into migration_record(batch_id,source_row_key,record_type,fingerprint,archive_key)
      values(batch,'row1','lead','hash','protected-fixture');
    raise exception 'Duplicate snapshot row accepted';
  exception when unique_violation then null; end;
  insert into inquiry(source_id,occurred_at) values(lead,now());
  begin
    insert into inquiry(source_id,occurred_at,stage) values(lead,now(),'won');
    raise exception 'Unlinked win accepted';
  exception when check_violation then null; end;
  begin
    insert into knowledge_revision(topic,revision,body,state) values('fixture',1,'test','approved');
    raise exception 'Unapproved knowledge accepted';
  exception when check_violation then null; end;
  insert into customer(name) values('Fixture') returning id into cust;
  insert into reservation(customer_id,kind,state,source) values(cust,'wedding','confirmed','fixture') returning id into booking;
  insert into financial_checkpoint values(booking,'quickbooks','test','invoice','USD',10000,2500,now(),false);
  insert into installment(reservation_id,ordinal,required_cents,label) values(booking,1,2500,'Deposit');
  begin
    insert into operation_task(kind,title,status) values('housekeeping','Fixture','done');
    raise exception 'Task completion missing timestamp accepted';
  exception when check_violation then null; end;
  if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname='pms_private' and c.relkind='r' and not c.relrowsecurity)
  then raise exception 'Private table lacks RLS'; end if;
end $$;
rollback;
