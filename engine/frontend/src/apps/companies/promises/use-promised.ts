import { useCompanyPromises } from '@/api/hooks/promises'
import { useCan } from '@/auth/can'

/**
 * One company's promises, to show. `list` is null with nothing to show: the helper is off, nothing
 * was promised, or this person has no Meetings tick, and then nothing is asked.
 */
export function usePromised(companyKey: string | null | undefined, most?: number) {
  const canSee = useCan('companies.meetings')
  const read = useCompanyPromises(companyKey ?? null, { limit: most, enabled: canSee })
  const list = read.data?.on === true && read.data.total > 0 ? read.data : null
  return { read, list }
}
