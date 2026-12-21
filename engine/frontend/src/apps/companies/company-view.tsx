/**
 * What we know about one company (PLAN-V10 B5), the same in the dialog and on its full page. The
 * work comes first (PLAN-V40 Part 4): the four boxes (the next lease end, the last talk, the deal
 * and the owner), then two columns once the view's own box has room.
 *
 * - **Left, about 60%, the work:** People (the first 5, then "Show all"), Activity (its meetings
 *   and calls in one list, `activity.tsx`), Deals (each open one's name opens our own deal page,
 *   for someone with the Deals tick, PLAN-V40 T4-5), Jobs (PLAN-V35 T4-4: its jobs in Ops, only for
 *   someone with the Ops tick and only while it has any, or to say its jobs couldn't be read, with
 *   "Try again", PLAN-V40 T4-5) and News and research.
 * - **Right, about 40%, the facts:** About (3 lines, then "More", and the facts the header doesn't
 *   say), Offices with each lease, Growth (Core Signal's saved numbers, PLAN-V30 T1-1, the same
 *   part as the lead card's) and, for people with the Lead Finder tick, the Lead Finder.
 *
 * The box decides, not the screen (`@container/company`, and `company-wide` in `index.css`): two
 * columns from 56rem (896px) of box, so the full page has them on a laptop with the menu open or
 * folded, and the 768px dialog, a tablet and a phone keep one column, in the same order.
 *
 * **Empty parts are one quiet line** (choice 22): "Not on record yet: growth, deals, news and
 * research, connections." A part with nothing in it has no heading. Side by side, the line is at
 * the foot of the left column. In one column it is the last thing on the page, after the facts
 * (PLAN-V40 T4-5), open or folded: before, it sat mid-page and read like the end. People and
 * Activity are the page's two answers, so they always show, and say so when empty.
 *
 * **A company with no facts at all** has one column the whole width, at every size (T4-5).
 *
 * **Each fact once** (choice 23): the header above the view says the industry, the city and the
 * staff count, so About doesn't. LinkedIn's count shows only when it differs, and a lone office's
 * count only when it isn't one of those two. The last call note is Activity's first note.
 *
 * **On a phone** (choice 24, PLAN-V40 T4-3) the order is the order of the work: the four boxes 2
 * by 2, People, Activity and Deals open, then the facts column's parts (About, Offices, Growth and
 * the Lead Finder) each folded closed behind its own heading, a 44px button. A tap opens one. The
 * phone is the screen here, not the box: a tablet and the dialog show the facts open.
 *
 * People and calls wait for HubSpot access to contacts and calls (PLAN-V10 C1). Call notes are
 * quotes from a source, so they are in the serif (DESIGN.md "Type").
 *
 * Research's button (PLAN-V29 T3-4; PLAN-V36 T4-1) isn't here: it sits at the top, by the
 * company's name, with the header's buttons (`CompanyActions` in `company-dialog.tsx`).
 */
import {
  Activity as ActivityIcon,
  Building2,
  ChevronDown,
  ExternalLink,
  HardHat,
  Hourglass,
  Link2,
  MapPin,
  Newspaper,
  Phone,
  PhoneCall,
  Target,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type {
  CompanyDeal,
  CompanyDetail,
  CompanyNote,
  CompanyOffice,
  CompanyPerson,
} from '@/api/types'
import { useCan } from '@/auth/can'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { GROWTH_TITLE, GrowthPart, growthOfPart, type GrowthView } from '@/components/growth'
import { dealPageHref } from '@/components/next-step/steps'
import { ResultBadge } from '@/components/result-badge'
import { SourceLink } from '@/components/source-link'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { formatDate, formatM2, formatNumber, melbourneDate } from '@/lib/format'
import { formatMoney } from '@/lib/money'
import { websiteHref } from '@/lib/safe-href'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { JobLineList, JobLinesFailed } from '@/apps/ops/job-lines'
import { useCompanyJobLines } from '@/apps/ops/use-job-lines'
import { JOBS } from '@/apps/ops/names'
import { CompanyActivity, ROW_FOCUS, ROW_LIST } from './activity'
import { ROWS_SHOWN, shownRows } from './activity-rows'
import { DealJump, DealMark, LastTalk, LeaseEnd, NotInHubSpot, StageMark } from './marks'
import { MoreText } from './more-text'
import { ShowAll } from './show-all'
import {
  ACTIVITY,
  LEASE_END,
  NO_PEOPLE_ON_RECORD,
  notOnRecord,
  PEOPLE,
  WAITING_FOR_PEOPLE,
} from './words'

/**
 * Room above a part when the page moves to show it (after "Show less", `keep-in-view.ts`): its
 * heading stops clear of the 56px top bar.
 */
const PART_ROOM = 'scroll-mt-20'

function Section({
  id,
  title,
  icon: Icon,
  count,
  fold = false,
  children,
}: {
  id: string
  title: string
  icon?: LucideIcon
  /** How many it holds, after its title: "People (3)". The part's name stays "People". */
  count?: number
  /** Folded closed behind its heading, which opens it: a facts part on a phone (choice 24). */
  fold?: boolean
  children: ReactNode
}) {
  const heading = (
    <>
      {Icon ? <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : null}
      <span id={id}>{title}</span>
      {count ? (
        <span className="font-normal text-muted-foreground tabular-nums">
          ({formatNumber(count)})
        </span>
      ) : null}
    </>
  )
  if (fold) {
    return (
      <section aria-labelledby={id} data-fold="" className={cn('border-t', PART_ROOM)}>
        <Collapsible>
          <h3 className="text-body font-semibold text-foreground">
            <CollapsibleTrigger className="group flex min-h-11 w-full items-center gap-2 rounded-sm py-3 text-left">
              {heading}
              <ChevronDown
                aria-hidden="true"
                className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]:rotate-180"
              />
            </CollapsibleTrigger>
          </h3>
          <CollapsibleContent className="flex flex-col gap-3 pb-5">{children}</CollapsibleContent>
        </Collapsible>
      </section>
    )
  }
  return (
    <section aria-labelledby={id} className={cn('flex flex-col gap-3 border-t pt-5', PART_ROOM)}>
      <h3 className="flex items-center gap-2 text-body font-semibold text-foreground">{heading}</h3>
      {children}
    </section>
  )
}

function Quiet({ children, icon: Icon }: { children: ReactNode; icon?: LucideIcon }) {
  return (
    <p className="flex items-start gap-2 text-ui text-muted-foreground">
      {Icon ? <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> : null}
      <span>{children}</span>
    </p>
  )
}

function Box({ label, children }: { label: string; children: ReactNode }) {
  return (
    // `relative`: a link inside may take the whole box as its hit area (the Deal box's).
    <div className="relative flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-3">
      <span className="text-caption text-muted-foreground">{label}</span>
      {/* A long one-word value, like an owner's email for a name, breaks inside its box. */}
      <div className="min-w-0 text-ui [overflow-wrap:anywhere]">{children}</div>
    </div>
  )
}

/** The Deals part's name, for its list and for the Deal box's link. */
const DEALS_ID = 'company-deals'

/**
 * Moves the page, and the focus, to the Deals part of the record the Deal box belongs to
 * (PLAN-V40 T4-5). The dialog draws the boxes above the view, so the part is looked for in the
 * whole dialog, or the whole page. The part stops clear of the top bar (`PART_ROOM`), at once:
 * nothing slides, so reduced motion has nothing to turn off. Focus lands on the heading, so a
 * screen reader says "Deals" and the next Tab goes into the first deal.
 */
function jumpToDeals(from: HTMLElement): void {
  const root = from.closest('[role=dialog]') ?? document
  const title = root.querySelector<HTMLElement>(`section[aria-labelledby=${DEALS_ID}] h3`)
  if (!title) return
  const part = title.closest('section')
  if (part && typeof part.scrollIntoView === 'function') {
    part.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
  }
  // A place to stand, not a stop for Tab.
  title.tabIndex = -1
  title.focus({ preventScroll: true })
}

/** The four boxes at the top: what a caller checks first. */
export function QuickBoxes({ company, today }: { company: CompanyDetail; today: string }) {
  return (
    <div data-slot="company-boxes" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Box label="Next lease end">
        <LeaseEnd date={company.next_lease_end} today={today} />
      </Box>
      <Box label="Last talk">
        <LastTalk date={company.last_talk} today={today} />
      </Box>
      <Box label="Deal">
        {/* With an open deal and its deals listed below, the mark is a link down to them. Until
            the record arrives (the dialog shows the list's row first) it is the plain mark. */}
        {company.deal === 'open' && company.deals.length > 0 ? (
          <DealJump href={`#${DEALS_ID}`} onJump={jumpToDeals} />
        ) : (
          <DealMark deal={company.deal} />
        )}
      </Box>
      <Box label="Owner">
        {company.owner ?? <span className="text-muted-foreground">No owner</span>}
      </Box>
    </div>
  )
}

interface FactLine {
  label: string
  value: ReactNode
}

/**
 * The facts the header above the view doesn't say already (choice 23): the website, the lifecycle
 * stage, the state and, only when it differs from the header's staff count, LinkedIn's count in
 * Australia. A fact with no value is left out, and named in the quiet line instead.
 */
function factsOf(company: CompanyDetail): FactLine[] {
  const website = websiteHref(company.domain)
  const linkedin = company.linkedin_staff
  const facts: FactLine[] = []
  if (website) {
    // 44px tall on touch, its words at the top, level with the facts beside it: the room to tap
    // is below them (PLAN-V33 T5-5). A long address runs onto the next line.
    facts.push({
      label: 'Website',
      value: <SourceLink href={website} wrap className="touch:pb-6" />,
    })
  }
  if (company.lifecycle_stage) {
    facts.push({ label: 'Lifecycle stage', value: company.lifecycle_stage })
  }
  if (company.state) {
    facts.push({ label: 'State', value: company.state })
  }
  if (linkedin !== null && linkedin !== company.staff) {
    facts.push({ label: 'Staff in Australia (LinkedIn)', value: formatNumber(linkedin) })
  }
  return facts
}

function About({ company, fold }: { company: CompanyDetail; fold: boolean }) {
  const description = company.description?.trim()
  const facts = factsOf(company)
  if (!description && facts.length === 0) {
    return null
  }
  return (
    <Section id="company-about" title="About" icon={Building2} fold={fold}>
      {description ? (
        <MoreText
          text={description}
          lines={3}
          about="about the company"
          className="max-w-prose text-body"
        />
      ) : null}
      {facts.length > 0 ? (
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {facts.map((fact) => (
            <div key={fact.label} className="flex min-w-0 flex-col">
              <dt className="text-caption text-muted-foreground">{fact.label}</dt>
              <dd className="min-w-0 text-ui [overflow-wrap:anywhere]">{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Section>
  )
}

/**
 * Core Signal's newest saved numbers, read free (PLAN-V30 T1-1), when there is something to say:
 * the numbers, why a read failed, or why none were read (a HubSpot company held back until Levi's
 * OK). Plain "none" has nothing to say, so it is in the quiet line.
 */
function growthToShow(company: CompanyDetail): GrowthView | null {
  const growth = growthOfPart(company.growth)
  return growth && !(growth.state === 'none' && !growth.problem) ? growth : null
}

function OfficeRow({
  office,
  staff,
  today,
}: {
  office: CompanyOffice
  /** Its headcount, or null when the page says that number already. */
  staff: number | null
  today: string
}) {
  const where = [office.level, office.street, office.city].filter(Boolean).join(', ')
  const size = office.office_m2 === null ? null : formatM2(Number(office.office_m2))
  const more = [
    size,
    office.quality,
    staff === null ? null : `${formatNumber(staff)} staff`,
  ].filter(Boolean)
  return (
    // The lease end sits beside the address once the list's own box has 24rem (384px), and under
    // it in a narrower one: the box decides, not the screen (PLAN-V40 T4-5). The facts column is
    // 346 to 378px on a 1200 to 1280px laptop, where side by side broke "38 staff" in two.
    <li
      data-slot="office-row"
      className="flex flex-col gap-1.5 px-3 py-2.5 @sm:flex-row @sm:items-start @sm:justify-between @sm:gap-4"
    >
      <div className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
        <span className="font-semibold">{office.label}</span>
        {where ? <span className="text-caption text-muted-foreground">{where}</span> : null}
        {more.length > 0 ? (
          <span className="text-caption text-muted-foreground">{more.join(' · ')}</span>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col @sm:items-end">
        <span className="text-caption text-muted-foreground">{LEASE_END}</span>
        <LeaseEnd date={office.lease_end} today={today} stacked={false} />
      </div>
    </li>
  )
}

function DealRow({ deal }: { deal: CompanyDeal }) {
  // No HubSpot user, no HubSpot login: no link to open (PLAN-V23 T3-4).
  const opens = useOpensHubSpot()
  // Our own deal page, for a person with the Deals tick (PLAN-V40 T4-5). The server gives the
  // deal's id only when that page opens it, so a closed deal has no link to a page saying so.
  const canOpenDeals = useCan('companies.deals')
  const page = canOpenDeals && deal.deal_id ? dealPageHref(deal.deal_id) : null
  const facts = [
    deal.amount_aud === null
      ? null
      : formatMoney(deal.amount_aud, { currency: 'AUD', decimals: 0 }),
    deal.close_date ? `Close ${formatDate(deal.close_date)}` : null,
    deal.owner,
    deal.stage,
  ].filter(Boolean)
  return (
    <li className="flex flex-col gap-1 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {page ? (
          // Underlined in the hairline colour, like a job's line under it, so it reads as a link
          // without hovering; 44px tall under a finger (DESIGN.md "Touch").
          <Link
            to={page}
            data-slot="deal-page-link"
            className="min-w-0 rounded-sm font-semibold text-foreground underline decoration-input underline-offset-4 [overflow-wrap:anywhere] hover:decoration-current touch:inline-flex touch:min-h-11 touch:items-center"
          >
            {deal.name}
          </Link>
        ) : (
          <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{deal.name}</span>
        )}
        <StageMark state={deal.state} />
      </div>
      {facts.length > 0 ? (
        <span className="text-caption text-muted-foreground">{facts.join(' · ')}</span>
      ) : null}
      {deal.next_step ? (
        <p className="[overflow-wrap:anywhere]">Next step: {deal.next_step}</p>
      ) : null}
      {deal.hubspot_url && opens ? (
        // On a narrow phone its two parts go one under the other, never cut short.
        <SourceLink
          href={deal.hubspot_url}
          label="Open the deal in HubSpot"
          wrap
          className="w-fit"
        />
      ) : null}
    </li>
  )
}

function PersonRow({
  person,
  onPrep,
}: {
  person: CompanyPerson
  onPrep?: CompanyViewProps['onPrep']
}) {
  return (
    <li className={cn('flex items-center justify-between gap-3 px-3 py-2', ROW_FOCUS)}>
      <div className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
        <span className="font-semibold">{person.name}</span>
        <span className="text-caption text-muted-foreground">
          {person.title ?? (person.phone ? null : 'No title on record')}
          {person.title && person.phone ? ' · ' : null}
          {/* A number stays whole: it goes to the next line, never breaks in the middle. */}
          {person.phone ? (
            <span data-slot="person-phone" className="whitespace-nowrap">
              {person.phone}
            </span>
          ) : null}
        </span>
      </div>
      {onPrep ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={(event) => {
            onPrep(person, event.currentTarget)
          }}
        >
          <PhoneCall aria-hidden="true" />
          Prep a call
          <span className="sr-only"> with {person.name}</span>
        </Button>
      ) : null}
    </li>
  )
}

/** Who to call: the first 5, then "Show all", so what happened last stays on the first screen. */
function People({
  company,
  waiting,
  onPrep,
}: {
  company: CompanyDetail
  waiting: boolean
  onPrep?: CompanyViewProps['onPrep']
}) {
  const [all, setAll] = useState(false)
  const listId = useId()
  const { people } = company
  return (
    <Section
      id="company-people"
      title={PEOPLE}
      icon={Phone}
      count={waiting ? undefined : people.length}
    >
      {waiting ? (
        <Quiet icon={Hourglass}>{WAITING_FOR_PEOPLE}</Quiet>
      ) : people.length > 0 ? (
        <>
          <ul id={listId} aria-labelledby="company-people" className={ROW_LIST}>
            {shownRows(people, all).map((person) => (
              <PersonRow key={person.id} person={person} onPrep={onPrep} />
            ))}
          </ul>
          {people.length > ROWS_SHOWN ? (
            <ShowAll
              open={all}
              onChange={setAll}
              controls={listId}
              what={`${formatNumber(people.length)} people`}
            />
          ) : null}
        </>
      ) : (
        <Quiet>{NO_PEOPLE_ON_RECORD}</Quiet>
      )}
    </Section>
  )
}

function NoteRow({ note }: { note: CompanyNote }) {
  return (
    <li className="flex flex-col gap-1 px-3 py-2.5">
      <p className="[overflow-wrap:anywhere]">{note.text}</p>
      {/* A gap between its lines when it wraps, so the words under the link leave it its 44px. */}
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
        {note.url ? <SourceLink href={note.url} /> : null}
        {note.date ? <span>{formatDate(note.date)}</span> : null}
        <span>Saved by {note.found_by === 'lead_finder' ? 'the Lead Finder' : 'call prep'}</span>
      </span>
    </li>
  )
}

function LeadSection({ company, fold }: { company: CompanyDetail; fold: boolean }) {
  const lead = company.lead
  if (!lead) return null
  return (
    <Section id="company-lead" title={lead.title} icon={Target} fold={fold}>
      <div className="flex flex-wrap items-center gap-3">
        <ResultBadge result={lead.result} />
        <span className="text-ui tabular-nums">
          Score {formatNumber(lead.score)}
          {lead.score_checked ? ` of ${formatNumber(lead.score_checked)}` : ''}
        </span>
        <span className="text-caption text-muted-foreground">
          Researched {formatDate(lead.found_at)}
        </span>
      </div>
      {lead.summary ? <p className="max-w-prose text-ui">{lead.summary}</p> : null}
      {lead.best_sign ? (
        <p className="text-ui">
          <span className="font-semibold">Best sign: </span>
          {lead.best_sign}
          {lead.sign_date ? (
            <span className="text-muted-foreground"> ({formatDate(lead.sign_date)})</span>
          ) : null}
        </p>
      ) : null}
      <Link
        to={lead.link}
        className="inline-flex w-fit items-center gap-1 rounded-sm text-ui underline underline-offset-4 touch:min-h-11"
      >
        <ExternalLink aria-hidden="true" className="size-4" />
        Open the lead card
      </Link>
    </Section>
  )
}

/**
 * What the record doesn't hold yet, in the page's own order, for the one quiet line (choice 22).
 * Connections waits for the customer list from Levi, so it is always one of them for now.
 */
function missingParts(company: CompanyDetail): string[] {
  const growth = growthOfPart(company.growth)
  return [
    company.industry ? null : 'industry',
    company.staff === null ? 'staff count' : null,
    company.description?.trim() ? null : 'description',
    websiteHref(company.domain) ? null : 'website',
    company.lifecycle_stage ? null : 'lifecycle stage',
    company.state ? null : 'state',
    company.offices.length > 0 ? null : 'offices',
    growth?.state === 'none' && !growth.problem ? 'growth' : null,
    company.deals.length > 0 ? null : 'deals',
    company.notes.length > 0 ? null : 'news and research',
    'connections',
  ].filter((part): part is string => part !== null)
}

/**
 * The two columns: one under 56rem (896px) of the view's own box, and about 60% and 40% from
 * there. `minmax(0, ...)` lets a column shrink under its longest word, so nothing pushes the page
 * wider than the screen.
 */
const COLUMNS =
  'grid grid-cols-1 gap-x-8 gap-y-5 company-wide:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'
/**
 * The record's own grid (PLAN-V40 T4-5): the work, the facts, then the quiet line.
 *
 * - **Side by side**, the facts run down both rows, and the quiet line takes the second row of the
 *   left column: the foot of the work. The second row takes what is left over, so the line sits
 *   right under the work however tall the facts are.
 * - **One column**, the three follow each other, so the quiet line is the last thing on the page.
 * - **No facts at all**, the work takes the whole width: no empty 40% beside it.
 */
const RECORD = `${COLUMNS} company-wide:grid-rows-[auto_1fr] has-[>[data-slot=company-facts]:empty]:grid-cols-1`
const COLUMN = 'flex min-w-0 flex-col gap-5'
/**
 * A part starts with a 1px line, but not the first one under the four boxes: the boxes' own edge
 * is the line there. The facts are under the boxes only when the columns are side by side. A
 * record with no facts at all has no second column to draw.
 */
const WORK_COLUMN = `${COLUMN} *:first:border-t-0 *:first:pt-0`
const FACTS_COLUMN = `${COLUMN} empty:hidden company-wide:*:first:border-t-0 company-wide:*:first:pt-0`
/** The facts on a phone: folded parts one under the other, a 1px line between and after them. */
const FOLDED_COLUMN = 'flex min-w-0 flex-col border-b empty:hidden'
/** The facts beside the work run down both rows of the record's grid. */
const FACTS_PLACE = 'company-wide:col-start-2 company-wide:row-span-2 company-wide:row-start-1'
/**
 * The quiet line: a 1px line above it, like a part. After a phone's folded facts, the folded
 * list's own last line is that line.
 */
const QUIET_LINE =
  'border-t pt-4 text-ui text-muted-foreground company-wide:col-start-1 company-wide:row-start-2 company-wide:self-start [[data-folded]:not(:empty)+&]:border-t-0 [[data-folded]:not(:empty)+&]:pt-0'

export interface CompanyViewProps {
  company: CompanyDetail
  /**
   * "Prep a call" for one of its people. Without it, no buttons show. `from` is the button
   * pressed: where focus goes back when the panel closes (PLAN-V40 T4-5).
   */
  onPrep?: (person: CompanyPerson, from: HTMLElement) => void
  today?: string
  /** False when the four boxes are already on screen above (the panel shows them first). */
  boxes?: boolean
}

export function CompanyView({
  company,
  onPrep,
  today = melbourneDate(),
  boxes = true,
}: CompanyViewProps) {
  const waiting = company.people_status === 'waiting'
  // Its jobs in Ops: a job's client is a HubSpot company, so a lead not in HubSpot yet has none.
  const jobs = useCompanyJobLines(company.source === 'hubspot' ? company.key : null)
  const growth = growthToShow(company)
  const lone = company.offices.length === 1
  // A phone folds the facts closed, so the work is what the first screens show (choice 24).
  const fold = useMediaQuery(PHONE)
  return (
    <div data-slot="company-view" className="@container/company">
      <div className="flex flex-col gap-5">
        {boxes && company.source === 'lead' ? <NotInHubSpot /> : null}
        {boxes ? <QuickBoxes company={company} today={today} /> : null}
        <div data-slot="company-record" className={RECORD}>
          {/* The work: who to call, and what happened last. */}
          <div data-slot="company-work" className={WORK_COLUMN}>
            <People company={company} waiting={waiting} onPrep={onPrep} />
            <Section id="company-activity" title={ACTIVITY} icon={ActivityIcon}>
              <CompanyActivity
                meetings={company.meetings ?? []}
                calls={company.calls}
                companyName={company.name}
                today={today}
                waiting={waiting}
                labelledBy="company-activity"
                callsMore={company.calls_more}
                meetingsMore={company.meetings_more}
                hubspotUrl={company.hubspot_url}
              />
            </Section>
            {company.deals.length > 0 ? (
              <Section id={DEALS_ID} title="Deals" icon={Link2}>
                <ul aria-labelledby={DEALS_ID} className={ROW_LIST}>
                  {company.deals.map((deal, index) => (
                    <DealRow key={`${deal.name}-${String(index)}`} deal={deal} />
                  ))}
                </ul>
              </Section>
            ) : null}
            {/* Nothing at all without the Ops tick, or while the company has no job. A read that
                failed says so, with "Try again" (PLAN-V40 T4-5). */}
            {jobs.lines ? (
              <Section id="company-jobs" title={JOBS} icon={HardHat}>
                <JobLineList lines={jobs.lines} companyId={company.key} />
              </Section>
            ) : jobs.failed ? (
              <Section id="company-jobs" title={JOBS} icon={HardHat}>
                <JobLinesFailed tryingAgain={jobs.tryingAgain} onTryAgain={jobs.tryAgain} />
              </Section>
            ) : null}
            {company.notes.length > 0 ? (
              <Section id="company-news" title="News and research" icon={Newspaper}>
                <ul aria-labelledby="company-news" className={ROW_LIST}>
                  {company.notes.map((note, index) => (
                    <NoteRow key={`${note.url ?? ''}-${String(index)}`} note={note} />
                  ))}
                </ul>
              </Section>
            ) : null}
          </div>
          {/* The facts: what the company is, where it sits and how it is growing. */}
          <div
            data-slot="company-facts"
            data-folded={fold ? '' : undefined}
            className={cn(fold ? FOLDED_COLUMN : FACTS_COLUMN, FACTS_PLACE)}
          >
            <About company={company} fold={fold} />
            {company.offices.length > 0 ? (
              <Section id="company-offices" title="Offices" icon={MapPin} fold={fold}>
                <ul aria-labelledby="company-offices" className={cn(ROW_LIST, '@container')}>
                  {company.offices.map((office, index) => (
                    <OfficeRow
                      key={`${office.label}-${String(index)}`}
                      office={office}
                      // A lone office's headcount is the company's: said once already.
                      staff={
                        lone &&
                        (office.linkedin_staff === company.staff ||
                          office.linkedin_staff === company.linkedin_staff)
                          ? null
                          : office.linkedin_staff
                      }
                      today={today}
                    />
                  ))}
                </ul>
              </Section>
            ) : null}
            {growth ? (
              <Section id="company-growth" title={GROWTH_TITLE} icon={TrendingUp} fold={fold}>
                <GrowthPart growth={growth} />
              </Section>
            ) : null}
            <LeadSection company={company} fold={fold} />
          </div>
          {/* What the record doesn't hold yet: after both, so one column ends with it. */}
          <p data-slot="not-on-record" className={QUIET_LINE}>
            {notOnRecord(missingParts(company))}
          </p>
        </div>
      </div>
    </div>
  )
}

/**
 * The shape of the view while it loads: the four boxes and three sections in the same two
 * columns, as tall as the real ones, still and grey, after 200 ms. A screen reader hears `label`
 * once.
 */
export function CompanyViewPending({
  label = 'Loading the company.',
  boxes = true,
}: {
  label?: string
  /** False when the four boxes are already on screen. */
  boxes?: boolean
}) {
  return (
    <Pending label={label}>
      <div className="@container/company">
        <div className="flex flex-col gap-5">
          {boxes ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
                  <Skeleton className="h-3.5 w-20" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3.5 w-16" />
                </div>
              ))}
            </div>
          ) : null}
          <div className={COLUMNS}>
            {[2, 1].map((sections, column) => (
              <div key={column} className={column === 0 ? WORK_COLUMN : FACTS_COLUMN}>
                {Array.from({ length: sections }, (_, index) => (
                  <div key={index} className="flex flex-col gap-3 border-t pt-5">
                    <Skeleton className="h-5 w-28" />
                    <SkeletonLines count={3} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Pending>
  )
}
