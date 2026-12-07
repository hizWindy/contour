/**
 * What every form in a job's panel does with a failed save (PLAN-V35 T4-3):
 * - **409 `job_changed`** (someone else saved first): the job is read again, the form closes, and
 *   the panel says so in plain words. The person's change was not saved.
 * - **422** with the wrong fields: each field shows the server's own words.
 * - **Anything else:** a toast, in the server's words, and the form stays as typed.
 */
import { useQueryClient } from '@tanstack/react-query'
import { fieldErrorMap, toApiProblem } from '@/api/client'
import { isJobChanged, readJobAgain } from '@/api/hooks/ops'
import { toastProblem } from '@/lib/problems'
import type { Errors } from './fields'

/**
 * It answers the fields' errors to show, or `null` when the
 * form should close (the job changed under it, and the panel now says so).
 */
export function useSaveProblem(
  jobId: string,
  onStale: () => void,
): (error: unknown) => Promise<Errors | null> {
  const client = useQueryClient()
  return async (error) => {
    if (isJobChanged(error)) {
      await readJobAgain(client, jobId)
      onStale()
      return null
    }
    const problem = toApiProblem(error)
    if (problem.status === 422 && problem.errors.length > 0) return fieldErrorMap(problem)
    toastProblem(error)
    return {}
  }
}
