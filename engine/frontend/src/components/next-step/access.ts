/**
 * What this person may open from a next step (PLAN-V31 T4-2), from who is signed in: the same
 * for Reporting's "Do next" and the Deals list (`steps.ts`).
 */
import { useMe } from '@/api/hooks/auth'
import { canUse, canWrite } from '@/auth/can'
import { hubSpotUserOf } from '@/auth/hubspot-user'
import type { NextStepAccess } from './steps'

export function useNextStepAccess(): NextStepAccess {
  const me = useMe().data
  return {
    companies: canUse(me, 'companies.companies'),
    callPrep: canWrite(me, 'companies.call_prep'),
    deals: canUse(me, 'companies.deals'),
    hubspot: hubSpotUserOf(me) !== 'none',
  }
}
