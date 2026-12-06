/**
 * The Facts tab (PLAN-V34 T4-4, choice 26): each fact with how sure it is, where it came from
 * and what the other sources said, with the company's ABN from ABN Lookup among them (T6-3,
 * choice 41); the flags where sources disagree; the numbers HubSpot and Signal Hire filled in;
 * Signal Hire's own record of the company; who they are, in the research's words; Can they pay
 * (T6-3); and Core Signal's record of the company (T5-5, choice 33). The staff, the open roles,
 * the office's facts and the space it will need are on Size and office, and the people on Who to
 * call, so each is said once.
 */
import type { LeadDetail, Schemas } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { formatDate, formatNumber } from '@/lib/format'
import { hostOf } from '@/lib/safe-href'
import { FactCaption, FactRow, FactTable, PlainRow, SourceFlags } from './fact-table'
import { CheckLine, Section, TabColumns } from './parts'
import { NOT_KNOWN_YET } from './top-words'
import {
  abnDetails,
  abnNameCheck,
  abnPage,
  abnStatus,
  sourceOf,
  websiteHref,
  yesNo,
  type AbnFacts,
  type Fact,
} from './words'

type SignalHireCompany = Schemas['SignalHireCompany']
type CompanyDetails = Schemas['CompanyDetails']
type CoreSignalPlace = NonNullable<CompanyDetails['offices']>[number]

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

/**
 * The company's ABN, from ABN Lookup (PLAN-V34 T6-3, choice 41), as one row of the facts table:
 * "Trading since 2009 · 17 years · ABN Lookup" and the ABN's page on ABN Lookup, then the number
 * as the ABR writes it with the entity type and the state, and a Check when ABN Lookup's name
 * isn't the card's. A cancelled ABN says so, never "trading". An ABN read from the company's own
 * site has that page as its second link. Every text came from ABN Lookup or the site, so all of it
 * is plain text, and the links go through `SourceLink`. "Not known yet" when there is none.
 */
function AbnRow({ abn }: { abn: AbnFacts | null | undefined }) {
  if (!abn) {
    return <PlainRow label="ABN">{NOT_KNOWN_YET}</PlainRow>
  }
  const page = abnPage(abn.number)
  const ownPage = abn.how_found === 'own_site' ? abn.source_url : null
  const check = abnNameCheck(abn)
  return (
    <PlainRow label="ABN">
      <div data-slot="abn" className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0 break-words">
            {abnStatus(abn)}
            <span className="text-muted-foreground"> · ABN Lookup</span>
          </span>
          {page ? <SourceLink href={page} /> : null}
        </div>
        <span className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
          <span className="min-w-0 break-words">{abnDetails(abn)}</span>
          {/* Its words may wrap: on a phone the label and the host don't fit one line. */}
          {ownPage ? <SourceLink href={ownPage} label="On its site" wrap /> : null}
        </span>
        {check ? <CheckLine slot="abn-check" words={check} /> : null}
      </div>
    </PlainRow>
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
        {/* How long it has traded, by its ABN, next to how healthy the research found it. */}
        <AbnRow abn={lead.abn} />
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

/** A place as Core Signal writes it, like `Perth, Western Australia, Australia`. */
function coreSignalPlace(office: CoreSignalPlace): string {
  return [office.city, office.state, office.country].filter(Boolean).join(', ') || 'Place not given'
}

const OWNERSHIP_WORDS = { private: 'Private', public: 'Public' } as const

/**
 * What Core Signal says about the company (PLAN-V34 T5-1 and T5-5, choice 33), from the same read
 * as its growth numbers: its industry, what it does, when it was founded, its size, whether it is
 * private or public, its main phone and general email, and its offices with the head office
 * marked. The phone and the email are the company's own, like its reception's, never a person's.
 * Its senior people are on Who to call. Every text came from Core Signal, so all of it is plain
 * text.
 */
function CoreSignalRecord({ company }: { company: CompanyDetails }) {
  const offices = company.offices ?? []
  const rows: [string, string][] = []
  if (company.industry) rows.push(['Industry', company.industry])
  if (company.founded_year) rows.push(['Founded', String(company.founded_year)])
  if (company.size_range) rows.push(['Size', company.size_range])
  if (company.ownership) rows.push(['Ownership', OWNERSHIP_WORDS[company.ownership]])
  if (company.phone) rows.push(['Main phone', company.phone])
  if (company.email) rows.push(['General email', company.email])
  return (
    <Section title="Core Signal's record">
      {rows.length > 0 ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="font-semibold">{label}</dt>
              <dd className="min-w-0 break-words">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {company.description ? <p className="max-w-prose">{company.description}</p> : null}
      {offices.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Offices</p>
          <ul className="list-disc pl-5" aria-label="Offices on Core Signal">
            {offices.map((office, index) => (
              <li key={`${coreSignalPlace(office)}-${index}`}>
                {coreSignalPlace(office)}
                {office.hq ? ' (head office)' : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-caption text-muted-foreground">
        From Core Signal's company read, with its growth numbers. The phone and the email are the
        company's own, like its reception's. Its senior people are on Who to call.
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
 * page. It changes no score or result yet. A card researched before the question says "Not known
 * yet": the backend sends the newer facts as unknown for every saved card (`NEWER_FACTS` in
 * `fields.py`). How long the company has traded is the facts table's ABN row (choice 41), with the
 * other facts that have a source and a page.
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
          {lead.coresignal_company ? <CoreSignalRecord company={lead.coresignal_company} /> : null}
        </>
      }
    />
  )
}
