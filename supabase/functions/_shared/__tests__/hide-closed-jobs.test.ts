import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'
import { dropHiddenClosedJobs, hideClosedJobsEnabled } from '../hidden-closed-jobs.ts'

// The closed/priority/recheck rules and the feed's RLS filter live in SQL and are tested in
// supabase/tests/hide_closed_jobs.test.sql. This covers what matching does with them.

function fakeClient(opts: { flag?: boolean; flagError?: string; closed?: string[]; rpcError?: string }) {
  const rpcCalls: unknown[] = []
  const client = {
    from: (table: string) => {
      assertEquals(table, 'growth_settings')
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve(
                opts.flagError
                  ? { data: null, error: { message: opts.flagError } }
                  : { data: opts.flag === undefined ? null : { hide_closed_jobs: opts.flag }, error: null },
              ),
          }),
        }),
      }
    },
    rpc: (fn: string, args: unknown) => {
      rpcCalls.push([fn, args])
      return Promise.resolve(opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: opts.closed ?? [], error: null })
    },
  }
  return { client: client as unknown as SupabaseClient, rpcCalls }
}

const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

Deno.test('flag off (or no settings row, or unreadable) means matching hides nothing', async () => {
  assertEquals(await hideClosedJobsEnabled(fakeClient({ flag: false }).client), false)
  assertEquals(await hideClosedJobsEnabled(fakeClient({}).client), false)
  assertEquals(await hideClosedJobsEnabled(fakeClient({ flagError: 'column does not exist' }).client), false)
  assertEquals(await hideClosedJobsEnabled(fakeClient({ flag: true }).client), true)
})

Deno.test('flag on: closed jobs are dropped from the page, the rest keep their order', async () => {
  const { client, rpcCalls } = fakeClient({ flag: true, closed: ['b'] })
  assertEquals(await dropHiddenClosedJobs(client, rows), [{ id: 'a' }, { id: 'c' }])
  assertEquals(rpcCalls, [['closed_job_ids_among', { p_job_ids: ['a', 'b', 'c'] }]])
})

Deno.test('no closed jobs, or an empty page: rows unchanged', async () => {
  assertEquals(await dropHiddenClosedJobs(fakeClient({ closed: [] }).client, rows), rows)
  const { client, rpcCalls } = fakeClient({})
  assertEquals(await dropHiddenClosedJobs(client, []), [])
  assertEquals(rpcCalls.length, 0)
})

Deno.test('a failing closed-job lookup fails the fetch instead of showing closed jobs silently', async () => {
  await assertRejects(() => dropHiddenClosedJobs(fakeClient({ rpcError: 'boom' }).client, rows), Error, 'boom')
})
