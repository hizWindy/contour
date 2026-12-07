/**
 * Edit person's line on the weekly report: whether this person gets one ("Gets a weekly report").
 * PLAN-V35 T5-2 builds it here (choice 33: everyone with a HubSpot user and the Call logs tick,
 * changeable in Admin). Until then it draws nothing, so nothing shows in Edit person.
 *
 * It sits right after "Live voice", among the lines that are about one person. It gets the person
 * being edited, and saves on its own, like the lines around it.
 */
import type { ReactNode } from 'react'
import type { Person } from '@/api/hooks'

export interface PersonLineProps {
  /** The person being edited. */
  person: Person
}

export function WeeklyReportLine(_props: PersonLineProps): ReactNode {
  return null
}
