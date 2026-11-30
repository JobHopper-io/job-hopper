import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'

// Matching's side of growth_settings.hide_closed_jobs. The closed rule itself is SQL
// (public.job_is_closed, migration 20261130120000); the feed hides through RLS.

/** growth_settings.hide_closed_jobs; false when unreadable, so matching never breaks over it. */
export async function hideClosedJobsEnabled(client: SupabaseClient): Promise<boolean> {
  const { data, error } = await client.from('growth_settings').select('hide_closed_jobs').eq('id', 1).maybeSingle()
  if (error) {
    console.error('fetch-jobs-for-matching: could not read hide_closed_jobs; not hiding closed jobs', { error: error.message })
    return false
  }
  return data?.hide_closed_jobs === true
}

/**
 * Drops rows whose job is closed (public.job_is_closed). Call only with hide_closed_jobs on.
 * The job ids go in the RPC body, so a 1000-row page fits.
 */
export async function dropHiddenClosedJobs<T extends { id: string }>(
  client: SupabaseClient,
  rows: T[],
): Promise<T[]> {
  if (rows.length === 0) return rows
  const { data, error } = await client.rpc('closed_job_ids_among', { p_job_ids: rows.map((r) => r.id) })
  if (error) throw new Error(`closed_job_ids_among: ${error.message}`)
  const closed = new Set((data as string[] | null) ?? [])
  return closed.size === 0 ? rows : rows.filter((r) => !closed.has(r.id))
}
