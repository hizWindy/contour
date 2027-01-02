/**
 * Made-up deals with no next meeting for the tests (PLAN-V41 T2-10), as
 * `GET /companies/deals/no-next-meeting` gives them: it is Tuesday 8 December 2026, 10:15 am in
 * Melbourne. The soonest to close is first, and a close date that has passed comes after.
 *
 * Made-up names only: Northwind, Sample Logistics, Sample Labs and Jo Sample.
 */
import type { DealTimes, DealToMeet, NoNextMeeting } from '@/api/hooks/no-next-meeting'
import {
  COMPANY,
  FRI_1030,
  FRI_930,
  JO,
  THU_2,
  THU_3,
  THU_LABEL,
  WED_10,
  WED_11,
  WED_LABEL,
  whenLabel,
} from './booking/fixtures'
import { MELBOURNE } from './fixtures'

/** One person works at Northwind and is on its deal, so the server names them. */
export const NORTHWIND_DEAL: DealToMeet = {
  deal_id: '7001',
  name: 'Head office fit-out',
  company_key: COMPANY.id,
  company_name: COMPANY.name,
  stage: 'Qualified Deal',
  amount_aud: '250000.00',
  close_date: '2026-12-20',
  contact_id: JO.id,
  contact_name: JO.name,
  time: { starts_at: WED_10, ends_at: WED_11, label: WED_LABEL },
}

/** Nobody, or more than one person, so the form asks who. */
export const LOGISTICS_DEAL: DealToMeet = {
  deal_id: '7002',
  name: 'Warehouse office',
  company_key: '9002',
  company_name: 'Sample Logistics',
  stage: 'Proposal',
  amount_aud: null,
  close_date: '2027-03-31',
  contact_id: null,
  contact_name: null,
  time: { starts_at: THU_2, ends_at: THU_3, label: THU_LABEL },
}

/** Its close date has passed. */
export const LABS_DEAL: DealToMeet = {
  deal_id: '7003',
  name: 'Lab refit',
  company_key: '9003',
  company_name: 'Sample Labs',
  stage: null,
  amount_aud: '90000.00',
  close_date: '2026-11-19',
  contact_id: null,
  contact_name: null,
  time: { starts_at: FRI_930, ends_at: FRI_1030, label: whenLabel(FRI_930) },
}

export const DEALS_TO_MEET_NOW = [NORTHWIND_DEAL, LOGISTICS_DEAL, LABS_DEAL]

const CONNECTED: DealTimes = {
  state: 'connected',
  sentence: null,
  time_zone: MELBOURNE,
  minutes: 60,
}

export function dealsToMeet(
  items: readonly DealToMeet[] = DEALS_TO_MEET_NOW,
  overrides: Partial<NoNextMeeting> = {},
): NoNextMeeting {
  return {
    state: 'ready',
    sentence: null,
    days_ahead: 60,
    total: items.length,
    items: [...items],
    times: items.length > 0 ? CONNECTED : null,
    ...overrides,
  }
}

/** The same deals, and why none of them has a free time. */
export function withNoTimes(state: DealTimes['state'], sentence: string): NoNextMeeting {
  return dealsToMeet(
    DEALS_TO_MEET_NOW.map((deal) => ({ ...deal, time: null })),
    { times: { ...CONNECTED, state, sentence } },
  )
}

/** There is no list, and the server says why. */
export function noDeals(state: NoNextMeeting['state'], sentence: string): NoNextMeeting {
  return dealsToMeet([], { state, sentence })
}
