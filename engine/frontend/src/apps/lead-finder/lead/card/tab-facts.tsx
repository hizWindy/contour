/**
 * The Facts tab (PLAN-V34 T4-4, choice 26): each fact with how sure it is, where it came from
 * and what the other sources said; the flags where sources disagree; the numbers HubSpot and
 * Signal Hire filled in; Signal Hire's own record of the company; who they are, in the research's
 * words; and Can they pay (T6-3). The staff, the open roles, the office's facts and the space it
 * will need are on Size and office, so each is said once.
 */
import type { LeadDetail, Schemas } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { formatDate, formatNumber } from '@/lib/format'
import { hostOf } from '@/lib/safe-href'
import { FactCaption, FactRow, FactTable, SourceFlags } from './fact-table'
import { Section, TabColumns } from './parts'
import { NOT_KNOWN_YET } from './top-words'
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
        {/* The site's host alone: with the domain as its label too, it said the same name twice
            and was too wide for the card's column (PLAN-V34 T6-3's browser check). */}
        <FactRow
          label="Website"
          value={
            websiteHref(facts.website.value) ? (
              <SourceLink href={websiteHref(facts.website.value)} />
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
        {/* The space it will need, and by when, are What to pitch's (PLAN-V34 T6-3, choice 43). */}
        {facts.growth_plan.value === true ? (
          <FactRow label="Growing" value="Yes" fact={facts.growth_plan} />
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
      {/* The second column can shrink to the card, so its words wrap on a phone instead of running
          past the card's edge (T4-6's review). */}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 [&_dd]:[overflow-wrap:anywhere]">
        <dt className="font-semibold">Name</dt>
        <dd>{company.name}</dd>
        {company.website ? (
          <>
            <dt className="font-semibold">Website</dt>
            <dd>
              {/* The site's host alone, as in the facts table: with the domain as its label too, it
                  said the same name twice. */}
              <SourceLink href={websiteHref(company.website)} wrap />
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
              <SourceLink href={company.linkedin_url} label="Company page" wrap />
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

/** "ASIC" for a page on ASIC's own site: the backend keeps a "no notice" only with one. */
function asicName(url: string | null): string | null {
  const host = hostOf(url)
  return host !== null && (host === 'asic.gov.au' || host.endsWith('.asic.gov.au')) ? 'ASIC' : null
}

/**
 * Can they pay (PLAN-V34 T6-3, choice 40): an insolvency or administration notice about the
 * company in the last 3 years, from ASIC's published notices: the answer and its source's name,
 * like "No insolvency notice in 3 years · ASIC", then the page's day, how sure it is and the
 * page. It changes no score or result yet. A card researched before the question has no part.
 */
function CanTheyPay({ lead }: { lead: LeadDetail }) {
  const notice = lead.facts.insolvency_notice
  if (!notice) {
    return null
  }
  const source = asicName(notice.source_url)
  return (
    <Section title="Can they pay">
      <div className="flex flex-col gap-0.5">
        {notice.value === null ? (
          <p>
            <span className="text-muted-foreground">Insolvency notices: </span>
            {NOT_KNOWN_YET}
          </p>
        ) : (
          <>
            <p>
              {notice.value
                ? 'An insolvency or administration notice in the last 3 years'
                : 'No insolvency notice in 3 years'}
              {source ? <span className="text-muted-foreground">{` · ${source}`}</span> : null}
            </p>
            <FactCaption fact={notice} />
          </>
        )}
      </div>
      {/* T6-2 adds ABN Lookup's years trading here, like "Trading since 2009 · 17 years · ABN
          Lookup", with a Check when its official name differs (choice 41). */}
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
          <CanTheyPay lead={lead} />
          {lead.signalhire_company ? <SignalHireRecord company={lead.signalhire_company} /> : null}
        </>
      }
    />
  )
}
