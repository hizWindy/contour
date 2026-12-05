/**
 * The Lead Finder's status line (PLAN-V33 T5-1, choice 33): "**9 leads** worth a look", its card's
 * big number, from the same read as the card. Only with the Results tick. Loaded late
 * (`lateSummary`), so the first visit stays as it was.
 */
import { useLeadFacets } from '@/api/hooks'
import { useCan } from '@/auth/can'
import { countOf } from '@/shell/status-facts'
import { StatusLine } from '@/shell/status-line'
import { EVERY_LEAD } from './home-words'
import { goodLeads, LEADS_WORTH_A_LOOK } from './status'

function GoodLeads() {
  const facets = useLeadFacets(EVERY_LEAD)
  const count = countOf(facets, (data) => goodLeads(data.result))
  return <StatusLine facts={[{ count, ...LEADS_WORTH_A_LOOK }]} />
}

export default function LeadFinderSummary() {
  return useCan('lead_finder.results') ? <GoodLeads /> : null
}
