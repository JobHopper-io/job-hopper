#!/usr/bin/env bash
# The Apollo reset and RPC grants through the local PostgREST API, where safeupdate is
# loaded (the path reset-apollo-limits takes). Needs `supabase start` and the migration
# 20261211130000_rpc_grants_and_apollo_reset.sql applied to the local database.
#
#   bash supabase/tests/apollo_reset_rest.test.sh
set -euo pipefail

status_json=$(supabase status -o json 2>/dev/null)
api=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["API_URL"])' "$status_json")
service=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["SERVICE_ROLE_KEY"])' "$status_json")
anon=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["ANON_KEY"])' "$status_json")
db=(psql "postgresql://postgres:postgres@127.0.0.1:54432/postgres" -v ON_ERROR_STOP=1 -Atq)

rpc() { # key, function, json body -> prints the HTTP status
  curl -s -o /tmp/apollo_reset_rest.out -w '%{http_code}' -X POST "$api/rest/v1/rpc/$2" \
    -H "apikey: $1" -H "Authorization: Bearer $1" -H 'Content-Type: application/json' -d "$3"
}
fail() { echo "FAIL: $*"; cat /tmp/apollo_reset_rest.out; echo; exit 1; }

"${db[@]}" -c "insert into public.apollo_limits (name, usage, credit_limit) values ('rest_reset_test', 7, 10)
  on conflict (name) do update set usage = 7"

# Signed-out and service-role callers of the budget functions.
code=$(rpc "$anon" refund_apollo_credits '{"p_name":"rest_reset_test","p_amount":5}')
[[ $code == 401 || $code == 403 ]] || fail "anon refund_apollo_credits returned $code"
code=$(rpc "$anon" reset_apollo_limits_usage '{}')
[[ $code == 401 || $code == 403 ]] || fail "anon reset_apollo_limits_usage returned $code"
[[ $("${db[@]}" -c "select usage from public.apollo_limits where name = 'rest_reset_test'") == 7 ]] || fail "anon changed usage"
echo "PASS anon cannot refund or reset through PostgREST (usage unchanged)"

code=$(rpc "$anon" check_phone_available '{"phone_input":"5550000000"}')
[[ $code == 200 ]] || fail "anon check_phone_available returned $code"
echo "PASS anon can still call check_phone_available"

# The reset itself: this is what failed every month with "UPDATE requires a WHERE clause".
code=$(rpc "$service" reset_apollo_limits_usage '{}')
[[ $code == 200 || $code == 204 ]] || fail "service_role reset returned $code"
[[ $("${db[@]}" -c "select count(*) from public.apollo_limits where usage <> 0") == 0 ]] || fail "counters not reset"
echo "PASS service_role reset through PostgREST (safeupdate loaded): every counter is 0"

code=$(rpc "$service" reset_apollo_limits_usage '{}')
[[ $code == 200 || $code == 204 ]] || fail "second reset returned $code"
echo "PASS reset is idempotent (nothing to update is not an error)"

"${db[@]}" -c "delete from public.apollo_limits where name = 'rest_reset_test'"
