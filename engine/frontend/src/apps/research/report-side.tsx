/**
 * The Research report's side panel (PLAN-V32 T3-4, choice 27): one box, about 40% of the width on a
 * laptop and under the answer on a phone (choice 32), with three parts split by thin lines.
 *
 * - **Who to call:** the answer's `who_to_call`, 2 or 3 people, best first: the leaders a public
 *   page named, then the job titles with no name. Each has its HubSpot mark, with an icon and words
 *   ("In HubSpot · last call 3 Nov, no answer", "Not in HubSpot yet", "2 people with this name in
 *   HubSpot", "No name found yet"), only when the server sends one (the Companies tick, TBC A6),
 *   and the page that names them. "In HubSpot" opens the contact, unless this person has no
 *   HubSpot user (`useOpensHubSpot`). An older report has none: "Not found".
 * - **Growth:** the shared Growth part's short form, in its own look, as call prep's quick look
 *   shows it: the staff now and a year ago, and the job ads open, with a small line (choice 27).
 *   Then the research's open roles and money raised, each found or "Not found".
 * - **In HubSpot:** the owner, the last contact, the open deals and the "Open in HubSpot" link,
 *   only when the server sends it (a HubSpot company, and the Companies tick).
 */
import {
  Building2,
  CirclePlus,
  CircleQuestionMark,
  UserRoundSearch,
  type LucideIcon,
} from 'lucide-react'
import type { CompanyReport, HubSpotMark, ReportOut, WhoToCall } from '@/api/types'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { GROWTH_TITLE, GrowthBrief, growthOfPart } from '@/components/growth'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { growthExtras, markOf, whenWords, type PersonMark } from './report-brief'
import { OutLink, Part, SourceNames } from './report-parts'
import {
  IN_HUBSPOT,
  LAST_CONTACT,
  NO_CONTACT,
  NO_OWNER,
  NOT_FOUND,
  OPEN_DEALS,
  OPEN_IN_HUBSPOT,
  OWNER,
  WHO_TO_CALL,
} from './words'

/** Each mark's icon, so a mark never rests on its words' colour (DESIGN.md "Accessibility"). */
const MARK_ICONS: Readonly<Record<HubSpotMark, LucideIcon>> = {
  in_hubspot: Building2,
  not_in_hubspot: CirclePlus,
  two_or_more: CircleQuestionMark,
  no_name: UserRoundSearch,
}

function Mark({ mark, href }: { mark: PersonMark; href: string | null }) {
  const opens = useOpensHubSpot()
  const Icon = MARK_ICONS[mark.mark]
  const linked = mark.mark === 'in_hubspot' && opens ? href : null
  return (
    <span
      data-slot="hubspot-mark"
      data-mark={mark.mark}
      className="inline-flex items-start gap-1.5"
    >
      <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span className="text-pretty">
        {linked ? <OutLink href={linked}>{mark.head}</OutLink> : mark.head}
        {mark.tail ? ` · ${mark.tail}` : null}
      </span>
    </span>
  )
}

function Person({ person, today }: { person: WhoToCall; today: string }) {
  const mark = markOf(person, today)
  const name = person.name?.trim()
  return (
    <li data-slot="who-to-call" className="flex flex-col gap-0.5">
      <p className="text-pretty">
        {name ? (
          <>
            <span className="font-semibold">{name}</span>
            <span className="text-muted-foreground">{` · ${person.title}`}</span>
          </>
        ) : (
          <span className="font-semibold">{person.title}</span>
        )}
      </p>
      {mark || person.source_url ? (
        <p className="flex flex-wrap items-start gap-x-3 gap-y-0.5 text-caption text-muted-foreground">
          {mark ? <Mark mark={mark} href={person.hubspot_url} /> : null}
          {person.source_url ? (
            <SourceNames sources={[{ source: 'web', url: person.source_url }]} />
          ) : null}
        </p>
      ) : null}
    </li>
  )
}

function WhoToCallPart({ people, today }: { people: readonly WhoToCall[]; today: string }) {
  return (
    <Part title={WHO_TO_CALL}>
      {people.length === 0 ? (
        <p className="text-muted-foreground">{NOT_FOUND}</p>
      ) : (
        <ul aria-label={WHO_TO_CALL} className="flex flex-col gap-3">
          {people.slice(0, 3).map((person, index) => (
            <Person
              key={`${person.name ?? person.title}-${String(index)}`}
              person={person}
              today={today}
            />
          ))}
        </ul>
      )}
    </Part>
  )
}

function GrowthPartOf({ row, body }: { row: ReportOut; body: CompanyReport }) {
  const growth = growthOfPart(row.growth ?? undefined)
  const extras = growthExtras(body)
  return (
    <Part title={GROWTH_TITLE}>
      {growth ? (
        <div data-slot="growth" className="flex flex-col">
          <GrowthBrief growth={growth} />
        </div>
      ) : null}
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {extras.map((extra) => (
          <div key={extra.label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-caption text-muted-foreground">{extra.label}</dt>
            <dd className="flex flex-col gap-0.5">
              {extra.value ? (
                <>
                  <span className="text-pretty">{extra.value}</span>
                  <SourceNames sources={extra.sources} />
                </>
              ) : (
                <span className="text-muted-foreground">{NOT_FOUND}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Part>
  )
}

function HubSpotPart({ row, today }: { row: ReportOut; today: string }) {
  const opens = useOpensHubSpot()
  const hubspot = row.hubspot
  if (!hubspot) return null
  const figures = [
    { label: OWNER, value: hubspot.owner?.trim() || NO_OWNER },
    {
      label: LAST_CONTACT,
      value: hubspot.last_contacted ? whenWords(hubspot.last_contacted, today) : NO_CONTACT,
    },
    { label: OPEN_DEALS, value: formatNumber(hubspot.open_deals) },
  ]
  return (
    <Part title={IN_HUBSPOT}>
      <dl aria-label={IN_HUBSPOT} className="grid grid-cols-3 gap-x-4 gap-y-2">
        {figures.map((figure) => (
          <div key={figure.label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-caption text-muted-foreground">{figure.label}</dt>
            <dd className="break-words">{figure.value}</dd>
          </div>
        ))}
      </dl>
      {opens && hubspot.hubspot_url ? (
        <OutLink href={hubspot.hubspot_url} className="w-fit">
          {OPEN_IN_HUBSPOT}
        </OutLink>
      ) : null}
    </Part>
  )
}

export function SidePanel({
  row,
  body,
  today,
  className,
}: {
  row: ReportOut
  body: CompanyReport
  today: string
  className?: string
}) {
  return (
    <aside
      data-slot="report-side"
      className={cn(
        'flex min-w-0 flex-col divide-y rounded-lg border bg-card text-ui text-card-foreground *:px-5 *:py-4',
        className,
      )}
    >
      <WhoToCallPart people={row.who_to_call ?? []} today={today} />
      <GrowthPartOf row={row} body={body} />
      <HubSpotPart row={row} today={today} />
    </aside>
  )
}
