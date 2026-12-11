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
