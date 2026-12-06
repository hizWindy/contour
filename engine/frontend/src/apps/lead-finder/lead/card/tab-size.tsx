/**
 * The Size and office tab (PLAN-V34 T4-4, choice 26): how many staff and how fast they grow, and
 * the office they have against the one they will need.
 *
 * - Staff: the staff in the city now, with its source and a Check when the sources disagree, and
 *   in 2 years.
 * - Growth: Core Signal's numbers (the same part as the company page's: the line, the headcount
 *   note and "Show the months"), and the open roles the careers page lists.
 * - Office: the office now against the space needed in 2 years, as two bars, at about 10 m² a
 *   person; the score's size and the fitout's worth; Claude's own size when the bars don't use
 *   it; and how long it has been at the address.
 * - Property record: the current office, each tool's records, and the tools that were off.
 *
 * Every text came from a web page, a tool or Claude, so all of it is plain text, and every link
 * goes through `SourceLink`.
 */
import type { LeadDetail, Schemas } from '@/api/types'
import { GROWTH_TITLE, GrowthPart, growthOfLead } from '@/components/growth'
import { Money } from '@/components/money'
import { formatDate, formatM2, formatNumber, formatStaff } from '@/lib/format'
import { FactRow, FactTable, SourceFlags } from './fact-table'
import { Section, TabColumns } from './parts'
import { PropertySection } from './property'
import { NOT_KNOWN_YET, officeSize } from './top-words'
import { WhyLine } from './why-now'
import { sourceOf, type Fact } from './words'

/** The m² a person the space is worked out at (the rules' `size.m2_per_staff`). */
const M2_A_PERSON = 10

function text(fact: Fact): string {
  return typeof fact.value === 'string' && fact.value !== '' ? fact.value : 'Not known'
}

function StaffSection({ lead }: { lead: LeadDetail }) {
  const facts = lead.facts
  const staff = typeof facts.staff_in_city.value === 'number' ? facts.staff_in_city.value : null
  const projected =
    lead.headcount?.projected ??
    (typeof facts.staff_projected.value === 'number' ? facts.staff_projected.value : null)
  const city = typeof facts.city.value === 'string' ? facts.city.value.trim() : ''
  return (
    <Section title="Staff">
      <SourceFlags lead={lead} facts={['staff_in_city']} />
      <FactTable caption={`Staff at ${lead.company}${city ? ` in ${city}` : ''}, with sources`}>
        <FactRow
          label="Now"
          value={
            staff === null
              ? NOT_KNOWN_YET
              : `${formatStaff(staff)}${facts.staff_from_linkedin ? ' on LinkedIn' : ''}`
          }
          fact={facts.staff_in_city}
          entry={sourceOf(lead, 'staff_in_city')}
        />
        <FactRow
          label="In 2 years"
          value={projected === null ? NOT_KNOWN_YET : `about ${formatStaff(projected)}`}
          fact={facts.staff_projected}
        />
      </FactTable>
    </Section>
  )
}

/**
 * How many open roles the company advertises, from its careers page or a public job board, and
 * the page's date (PLAN-V29 T2-2, choice 13): a count goes out of date fast. It changes no result
 * or score yet.
 */
function OpenRoles({ fact }: { fact: Schemas['Fact_int_'] }) {
  if (fact.value === null) {
    return 'Not known'
  }
  return (
    <span className="flex flex-col gap-0.5">
      <span className="tabular-nums">
        {fact.value === 0 ? 'None advertised' : formatNumber(fact.value)}
      </span>
      <span className="text-caption text-muted-foreground">
        {fact.source_date ? `As of ${formatDate(fact.source_date)}` : 'Date not known'}
      </span>
    </span>
  )
}

/** Core Signal's numbers and the open roles. A card made before both has no Growth part. */
function GrowthSection({ lead }: { lead: LeadDetail }) {
  const growth = growthOfLead(lead)
  if (!growth && !lead.facts.open_roles) {
    return null
  }
  return (
    <Section title={GROWTH_TITLE}>
      {growth ? <GrowthPart growth={growth} /> : null}
      {/* A card researched before PLAN-V29 T2-2 has no open roles at all: no row. */}
      {lead.facts.open_roles ? (
        <FactTable caption={`Open roles at ${lead.company}, with their source`}>
          <FactRow
            label="Open roles"
            value={<OpenRoles fact={lead.facts.open_roles} />}
            fact={lead.facts.open_roles}
          />
        </FactTable>
      ) : null}
    </Section>
  )
}

/** One size as a bar, against the larger of the two. The words above say the size. */
function SizeBar({
  label,
  m2,
  estimated,
  most,
  words,
  slot,
}: {
  label: string
  m2: number
  estimated: boolean
  most: number
  words: string
  slot: string
}) {
  const width = most > 0 ? Math.min(100, (m2 / most) * 100) : 0
  return (
    <div data-slot={slot} className="flex flex-col gap-1">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold">{label}</span>
        <span className="tabular-nums">{formatM2(m2, estimated)}</span>
      </p>
      <span aria-hidden="true" className="relative block h-1.5 rounded-xs bg-muted">
        <span className="absolute inset-0 block rounded-xs border border-input" />
        <span
          className="absolute inset-y-0 left-0 block rounded-xs bg-muted-foreground/70"
          style={{ width: `${String(width)}%` }}
        />
      </span>
      <span className="text-caption text-muted-foreground">{words}</span>
    </div>
  )
}

function OfficeSection({ lead }: { lead: LeadDetail }) {
  const now = officeSize(lead)
  const needed = lead.space?.projected_m2 ?? null
  const staffNeed = lead.space?.now_m2 ?? null
  const most = Math.max(now?.m2 ?? 0, needed ?? 0)
  const facts = lead.facts
  const why = lead.why_now
  // Claude's own size, when neither the bars nor Why now's size line already say it.
  const claude =
    typeof facts.office_m2.value === 'number' &&
    now?.source !== 'Claude' &&
    why?.size.basis !== 'research'
      ? facts.office_m2.value
      : null
  return (
    <Section title="Office">
      {now === null && needed === null ? (
        <p className="text-muted-foreground">The office&apos;s size isn&apos;t known yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {now ? (
            <SizeBar
              slot="office-now"
              label="Now"
              m2={now.m2}
              estimated={now.estimated}
              most={most}
              words={`${now.estimated ? 'Estimated' : 'Confirmed'}${now.source ? `, from ${now.source}` : ''}`}
            />
          ) : (
            <p>
              <span className="font-semibold">Now: </span>
              <span className="text-muted-foreground">{NOT_KNOWN_YET}</span>
            </p>
          )}
          {needed !== null ? (
            <SizeBar
              slot="office-needed"
              label="Needed in 2 years"
              m2={needed}
              estimated
              most={most}
              words={
                staffNeed === null
                  ? `At about ${String(M2_A_PERSON)} m² a person.`
                  : `At about ${String(M2_A_PERSON)} m² a person. The staff need ${formatM2(staffNeed, true)} today.`
              }
            />
          ) : null}
        </div>
      )}
      {why ? (
        <div className="flex flex-col gap-0.5">
          <p className="font-semibold">Size and worth</p>
          <WhyLine line={why.size} />
        </div>
      ) : lead.fitout_aud ? (
        <p>
          <span className="font-semibold">Fitout worth: </span>
          <Money value={lead.fitout_aud} currency="AUD" decimals={0} about />, at the minimum rate
          per m².
        </p>
      ) : null}
      <SourceFlags lead={lead} facts={['office_m2', 'office_since', 'last_fitout', 'lease_end']} />
      <FactTable caption={`The office of ${lead.company}, with sources`}>
        {claude !== null ? (
          <FactRow
            label="Claude's size"
            value={formatM2(claude, facts.office_m2.label !== 'confirmed')}
            fact={facts.office_m2}
            entry={sourceOf(lead, 'office_m2')}
          />
        ) : null}
        <FactRow
          label="At this address since"
          value={text(facts.office_since)}
          fact={facts.office_since}
          entry={sourceOf(lead, 'office_since')}
        />
        <FactRow
          label="Last move or fitout"
          value={text(facts.last_fitout)}
          fact={facts.last_fitout}
          entry={sourceOf(lead, 'last_fitout')}
        />
      </FactTable>
    </Section>
  )
}

export function SizeTab({ lead }: { lead: LeadDetail }) {
  return (
    <TabColumns
      first={
        <>
          <StaffSection lead={lead} />
          <GrowthSection lead={lead} />
        </>
      }
      second={
        <>
          <OfficeSection lead={lead} />
          <PropertySection lead={lead} />
        </>
      }
    />
  )
}
