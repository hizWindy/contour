/**
 * Edit person's line on their Outlook calendar: "Outlook calendar: connected", with Disconnect.
 * PLAN-V35 T6-2 builds it here (choice 40: each person connects their own calendar, and an admin
 * can disconnect anyone). Until then it draws nothing, so nothing shows in Edit person.
 *
 * It sits right after "HubSpot user", the other account a person is linked to. It gets the person
 * being edited, and saves on its own, like the lines around it.
 */
import type { ReactNode } from 'react'
import type { Person } from '@/api/hooks'

export interface PersonLineProps {
  /** The person being edited. */
  person: Person
}

export function OutlookCalendarLine(_props: PersonLineProps): ReactNode {
  return null
}
