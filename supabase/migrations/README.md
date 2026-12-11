# Migrations

## Function grants

Since `20261211130000_rpc_grants_and_apollo_reset.sql`, new functions in `public` are executable only by `postgres` and `service_role` (default privileges).

- A function the frontend calls via `supabase.rpc` needs an explicit `grant execute on function ... to authenticated` (or `anon` for signed-out pages) in its migration.
- A `security definer` function granted to `authenticated` must check `auth.uid()` itself.
- Server-only functions (edge functions, cron, triggers, other SQL) need no grant.

## safeupdate

PostgREST loads `safeupdate`: an `update` or `delete` without a `where` clause fails when it runs through RPC. Add a `where` (for example `where usage <> 0`).

Tests: `supabase/tests/rpc_grants.test.sql` and `supabase/tests/apollo_reset_rest.test.sh`.
