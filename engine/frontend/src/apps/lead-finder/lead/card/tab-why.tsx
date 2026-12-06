/**
 * The Why call now tab (PLAN-V34 T4-4, choice 26), the one the card opens on: Why now (Claude's
 * reason, how sure it is, the likely next step, When, Missing, its sources, and who wrote it, when
 * and for how much), then the signs of an office change, strongest first, with what counts in the
 * company's favour and the timing advice.
 *
 * Every text came from a web page or from Claude, so all of it is plain text, and every link goes
 * through `SourceLink`.
 */
import type { LeadDetail } from '@/api/types'
import { TabColumns } from './parts'
import { SignsSection } from './signs'
import { WhyNowSection } from './why-now'

export function WhyCallNowTab({ lead }: { lead: LeadDetail }) {
  return <TabColumns first={<WhyNowSection lead={lead} />} second={<SignsSection lead={lead} />} />
}
