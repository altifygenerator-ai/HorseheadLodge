#!/usr/bin/env bash
# Disposable CI database already initialized with the private schema.
set -euo pipefail
sql=(psql -X -qAt -v ON_ERROR_STOP=1)
guest=$("${sql[@]}" -c "insert into pms_private.customer(name) values ('Concurrency fixture') returning id")
"${sql[@]}" -c "insert into pms_private.resource(id,name,kind,active) values ('race','Race fixture','lodging',true)"
hold="select pms_private.create_hold('cabin','$guest',array['race'],'2031-05-02','2031-05-04',now()+interval '1 hour',100,false)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# Signal from the first session only after its hold is acquired and uncommitted.
"${sql[@]}" >"$tmp/first" <<SQL &
begin;
$hold;
\! touch "$tmp/acquired"
select pg_sleep(2);
commit;
SQL
first=$!
for _ in {1..100}; do
  if [[ -f "$tmp/acquired" ]]; then break; fi
  sleep .1
done
test -f "$tmp/acquired"
if "${sql[@]}" -v VERBOSITY=verbose -c "$hold" >"$tmp/second" 2>&1; then
  echo "Overlapping hold committed" >&2
  exit 1
fi
wait "$first"
grep -q '23P01' "$tmp/second"
test "$("${sql[@]}" -c "select count(*) from pms_private.allocation where resource_id='race' and state='held'")" = 1

# Cross-workflow race: wedding package holds the same cabin as a direct stay.
"${sql[@]}" -c "insert into pms_private.resource(id,name,kind,active) values ('race-hall','Race hall','event',true),('race-cabin','Race cabin','lodging',true)"
wedding="select pms_private.create_wedding_hold('$guest',array['race-hall','race-cabin'],array['2031-05-02 08:00-05'::timestamptz,'2031-05-02 00:00-05'::timestamptz],array['2031-05-02 18:00-05'::timestamptz,'2031-05-04 00:00-05'::timestamptz],now()+interval '1 hour',100,true)"
stay="select pms_private.create_hold('cabin','$guest',array['race-cabin'],'2031-05-03','2031-05-04',now()+interval '1 hour',100,false)"
"${sql[@]}" >"$tmp/wedding" <<SQL &
begin;
$wedding;
\! touch "$tmp/wedding-acquired"
select pg_sleep(2);
commit;
SQL
first=$!
for _ in {1..100}; do
  if [[ -f "$tmp/wedding-acquired" ]]; then break; fi
  sleep .1
done
test -f "$tmp/wedding-acquired"
if "${sql[@]}" -v VERBOSITY=verbose -c "$stay" >"$tmp/stay" 2>&1; then
  echo "Direct cabin committed over wedding package" >&2
  exit 1
fi
wait "$first"
grep -q '23P01' "$tmp/stay"
test "$("${sql[@]}" -c "select count(*) from pms_private.allocation where resource_id in ('race-hall','race-cabin') and state='held'")" = 2
