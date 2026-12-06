/**
 * What to pitch, on Size and office (PLAN-V34 T6-3, choices 40, 42 and 43): the building and its
 * floors, when the office last had a move or fitout and how long ago, the building's green rating
 * or the company's green goal, the space the company says it will need and by when, the job's size
 * and worth, and Contour's most alike job from the look-alikes, with a link to them.
 *
 * Each is said once: the last fitout and the size and worth moved here from the Office section,
 * and the space it will need from the Facts tab. The research's building shows when it found one,
 * or when the property record below names none. A card researched before the building and green
 * questions has neither line.
 *
 * Every text came from a web page or from Claude, so all of it is plain text, and every link goes
 * through `SourceLink`.
 */
import { useLeadSimilar } from '@/api/hooks'
import type { LeadDetail, Schemas } from '@/api/types'
import { Money } from '@/components/money'
import { PendingText } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { formatM2, melbourneDate } from '@/lib/format'
import { FactRow, FactTable, PlainRow, SourceFlags } from './fact-table'
import { Section } from './parts'
import { useOpenTab } from './tabs'
import { NOT_KNOWN_YET } from './top-words'
import { hasOffice, officeAddress } from './v16-words'
import { WhyLine } from './why-now'
import { fitoutAge, sourceOf, type Fact } from './words'

/** "Like Northwind Partners (Level 9 fitout)": a client with deals, and its first deal's name. */
function likeWords(deal: Schemas['DealLookalike']): string {
  const job = deal.deal_names.find((name) => name.trim() !== '')
  return job ? `Like ${deal.name} (${job})` : `Like ${deal.name}`
}

/**
 * Contour's most alike job (choice 42): the first client with deals in the look-alikes, which
 * come first by how alike they read. No new data: the HubSpot and research tab lists them all,
 * and "Look-alikes →" opens it. A load that fails says nothing here: that tab says why.
 */
function LikeOurJob({ leadId }: { leadId: string }) {
  const similar = useLeadSimilar(leadId)
  const openTab = useOpenTab()
  if (similar.error) {
    return null
  }
  const deal = similar.data?.deals[0]
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {!similar.data ? (
        <PendingText label="Loading the look-alikes." />
      ) : (
        <span>{deal ? likeWords(deal) : 'No Contour job reads alike yet.'}</span>
      )}
      {openTab ? (
        <Button
          type="button"
          variant="link"
          className="h-auto p-0 text-ui touch:min-h-11"
          onClick={() => {
            openTab('hubspot')
          }}
        >
          Look-alikes →
        </Button>
      ) : null}
    </p>
  )
}

/** The space the company says it will need, and by when. */
function spaceWords(lead: LeadDetail): string {
  const needed = lead.facts.size_needed_m2.value
  const by = lead.facts.growth_by.value
  if (needed === null) {
    return by ? `Size not known yet, by ${by}` : NOT_KNOWN_YET
  }
  return `About ${formatM2(needed)}${by ? ` by ${by}` : ''}`
}

/** A text fact's words, or "Not known yet". */
function words(fact: Fact): string {
  return typeof fact.value === 'string' && fact.value.trim() !== '' ? fact.value : NOT_KNOWN_YET
}

export function WhatToPitch({ lead }: { lead: LeadDetail }) {
  const facts = lead.facts
  const why = lead.why_now
  const lastFitout = facts.last_fitout.value
  const { building, green } = facts
  // The property record below names the building when the research found none.
  const officeNamed = hasOffice(lead.office) && officeAddress(lead.office) !== null
  return (
    <Section title="What to pitch">
      <SourceFlags lead={lead} facts={['last_fitout']} />
      <FactTable caption={`What to pitch to ${lead.company}, with sources`}>
        {building && (building.value || !officeNamed) ? (
          <FactRow label="Building" value={words(building)} fact={building} />
        ) : null}
        <FactRow
          label="Last move or fitout"
          value={
            lastFitout ? (fitoutAge(lastFitout, melbourneDate()) ?? lastFitout) : NOT_KNOWN_YET
          }
          fact={facts.last_fitout}
          entry={sourceOf(lead, 'last_fitout')}
        />
        {green ? <FactRow label="Green rating or goal" value={words(green)} fact={green} /> : null}
        <FactRow
          label="Space it says it needs"
          value={spaceWords(lead)}
          fact={facts.size_needed_m2.value === null ? facts.growth_by : facts.size_needed_m2}
        />
        {why ? (
          <PlainRow label="Size and worth">
            <WhyLine line={why.size} />
          </PlainRow>
        ) : lead.fitout_aud ? (
          <PlainRow label="Fitout worth">
            About <Money value={lead.fitout_aud} currency="AUD" decimals={0} />, at the minimum rate
            per m²
          </PlainRow>
        ) : null}
      </FactTable>
      <LikeOurJob leadId={lead.id} />
    </Section>
  )
}
