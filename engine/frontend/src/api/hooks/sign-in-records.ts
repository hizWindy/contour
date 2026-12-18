/**
 * How long sign-in records are kept, for the sign-in page's line (PLAN-V26 choice 15). The public
 * health answer says it, and says nothing until Levi's OK. It is the one read the sign-in page
 * shares with "is this the demo site" (`demo.ts`).
 */
import { useQuery } from '@tanstack/react-query'
import { publicHealthQueryOptions } from './demo'

export function useSignInRecords(): number | null {
  const health = useQuery(publicHealthQueryOptions())
  const days = health.data?.sign_in_records_days
  return typeof days === 'number' ? days : null
}
