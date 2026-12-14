create table pms_private.finance_history (
 id bigint generated always as identity primary key,
 key text not null, observed_at timestamptz not null default now(), data jsonb not null
);
alter table pms_private.finance_history enable row level security;
revoke all on pms_private.finance_history from public,anon,authenticated,service_role,horsehead_runtime;
insert into pms_private.finance_history(key,observed_at,data)
 select key,checked_at,data from pms_private.finance_check where checked_at is not null and key<>'worker';
create function pms_private.finance_history_change() returns trigger language plpgsql set search_path='' as $$
begin
 if new.key<>'worker' and new.checked_at is not null and (tg_op='INSERT' or new.data is distinct from old.data) then
 insert into pms_private.finance_history(key,observed_at,data) values(new.key,new.checked_at,new.data);
 end if;
 return new;
end; $$;
revoke all on function pms_private.finance_history_change() from public,anon,authenticated,service_role,horsehead_runtime;
create trigger finance_history_change after insert or update of data on pms_private.finance_check for each row execute function pms_private.finance_history_change();
