/**
 * The Facts tab (PLAN-V34 T4-4, choice 26): each fact with how sure it is, where it came from
 * and what the other sources said; the flags where sources disagree; the numbers HubSpot and
 * Signal Hire filled in; Signal Hire's own record of the company; and who they are, in the
 * research's words. The staff, the open roles and the office's facts are on Size and office, so
 * each is said once.
 */
import type { LeadDetail, Schemas } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { formatDate, formatM2, formatNumber } from '@/lib/format'
import { FactRow, FactTable, SourceFlags } from './fact-table'
import { Section, TabColumns } from './parts'
import { sourceOf, websiteHref, yesNo, type Fact } from './words'

type SignalHireCompany = Schemas['SignalHireCompany']

/** The numbers another source filled in where the web research found none: one plain note each. */
function FromSource({ title, notes }: { title: string; notes: string[] }) {
  if (notes.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-1 text-muted-foreground">
      <p className="font-semibold text-foreground">{title}</p>
      <ul className="list-disc pl-5">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </div>
  )
}

function Facts({ lead }: { lead: LeadDetail }) {
  const facts = lead.facts
  const nameEntry = sourceOf(lead, 'name')
  const needed = typeof facts.size_needed_m2.value === 'number' ? facts.size_needed_m2.value : null
  const text = (fact: Fact): string =>
    typeof fact.value === 'string' && fact.value !== '' ? fact.value : 'Not known'
  return (
    <Section title="Facts">
      <SourceFlags lead={lead} facts={['name', 'website', 'city', 'industry']} />
      <FactTable caption={`Facts about ${lead.company}, with their sources`}>
        {nameEntry ? (
          <FactRow
            label="Company name"
            value={facts.name}
            fact={{ value: facts.name, label: null, source_url: null, source_date: null }}
            entry={nameEntry}
          />
        ) : null}
        <FactRow
          label="Website"
          value={
            websiteHref(facts.website.value) ? (
              <SourceLink
                href={websiteHref(facts.website.value)}
                label={String(facts.website.value)}
              />
            ) : (
              'Not known'
            )
          }
          fact={facts.website}
          entry={sourceOf(lead, 'website')}
        />
        <FactRow
          label="City"
          value={text(facts.city)}
          fact={facts.city}
          entry={sourceOf(lead, 'city')}
        />
        <FactRow
          label="Industry"
          value={text(facts.industry)}
          fact={facts.industry}
          entry={sourceOf(lead, 'industry')}
        />
        <FactRow label="Owner" value={text(facts.owner)} fact={facts.owner} />
        <FactRow
          label="Local team runs the project"
          value={yesNo(facts.local_team_runs_project.value)}
          fact={facts.local_team_runs_project}
        />
        <FactRow label="Healthy business" value={yesNo(facts.healthy.value)} fact={facts.healthy} />
        <FactRow
          label="The office matters"
          value={yesNo(facts.office_matters.value)}
          fact={facts.office_matters}
        />
        <FactRow
          label="Expected move"
          value={text(facts.expected_move)}
          fact={facts.expected_move}
        />
        {facts.growth_plan.value === true ? (
          <FactRow
            label="Growing"
            value={
              needed === null
                ? 'Yes'
                : `Will need about ${formatM2(needed)}${facts.growth_by.value ? ` by ${String(facts.growth_by.value)}` : ''}`
            }
            fact={facts.growth_plan}
          />
        ) : null}
      </FactTable>
      <FromSource title="From HubSpot" notes={lead.from_hubspot} />
      <FromSource title="From Signal Hire" notes={lead.from_signalhire} />
    </Section>
  )
}

/** A place as Signal Hire writes it, like `Melbourne, Victoria, Australia`. */
function placeOf(office: SignalHireCompany['offices'][number]): string {
  return [office.city, office.area, office.country].filter(Boolean).join(', ') || 'Place not given'
}

/**
 * What Signal Hire says about the company: its checked name, website, industry, LinkedIn page, the
 * staff in all, and the offices with the head office marked. Every text came from Signal Hire, so
 * all of it is plain text, and the two links go through `SourceLink`.
 */
function SignalHireRecord({ company }: { company: SignalHireCompany }) {
  return (
    <Section title="Signal Hire's record">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="font-semibold">Name</dt>
        <dd>{company.name}</dd>
        {company.website ? (
          <>
            <dt className="font-semibold">Website</dt>
            <dd>
              <SourceLink href={websiteHref(company.website)} label={company.website} />
            </dd>
          </>
        ) : null}
        {company.industry ? (
          <>
            <dt className="font-semibold">Industry</dt>
            <dd>{company.industry}</dd>
          </>
        ) : null}
        {company.linkedin_url ? (
          <>
            <dt className="font-semibold">LinkedIn</dt>
            <dd>
              <SourceLink href={company.linkedin_url} label="Company page" />
            </dd>
          </>
        ) : null}
        {company.staff_count !== null ? (
          <>
            <dt className="font-semibold">Staff in all</dt>
            <dd>
              About {formatNumber(company.staff_count)}, an estimate for every office, not the one
              in this city
            </dd>
          </>
        ) : null}
      </dl>
      {company.staffing_company ? (
        <p className="text-muted-foreground">Signal Hire marks it as a staffing company.</p>
      ) : null}
      {company.offices.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Offices</p>
          <ul className="list-disc pl-5" aria-label="Offices on Signal Hire">
            {company.offices.map((office, index) => (
              <li key={`${placeOf(office)}-${index}`}>
                {placeOf(office)}
                {office.head_office ? ' (head office)' : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-caption text-muted-foreground">
        Read from Signal Hire on {formatDate(company.fetched_at)}. A saved copy is used for a month,
        so each company is paid for once a month.
      </p>
    </Section>
  )
}

/** What the company does, in the research's words (PLAN-V34 T4-4). Nothing when it has none. */
function WhoTheyAre({ lead }: { lead: LeadDetail }) {
  const lines = lead.who_they_are ?? []
  if (lines.length === 0) {
    return null
  }
  return (
    <Section title="Who they are">
      <ul className="flex max-w-prose list-disc flex-col gap-1 pl-5">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Section>
  )
}

export function FactsTab({ lead }: { lead: LeadDetail }) {
  return (
    <TabColumns
      first={<Facts lead={lead} />}
      second={
        <>
          <WhoTheyAre lead={lead} />
          {lead.signalhire_company ? <SignalHireRecord company={lead.signalhire_company} /> : null}
        </>
      }
    />
  )
}
