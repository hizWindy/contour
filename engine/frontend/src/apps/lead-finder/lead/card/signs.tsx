/**
 * The signs of an office change, on the Why call now tab (PLAN-V34 T4-4, choice 26): every sign
 * that counts, strongest first (`strongestFirst`, the backend's order), each with what happened,
 * its points as a bar, its date, confirmed or estimated, and its page. The top one says "Best
 * sign". The first three show at once. A sign only the search found says "From the search, not
 * checked by the research" (PLAN-V21 T1-8).
 *
 * Then "When to call" (PLAN-V34 T6-3): space for sublease, and whether the signs have a
 * return-to-office rule or a merger.
 *
 * Then "In its favour": the rules' boosters the company has, like "can pay" from a recent capital
 * raise (PLAN-V30 T2-4, from Core Signal's funding rounds), each with what was found, the rules'
 * own words for it and its source. A sign or a booster from Core Signal names it as its source:
 * it has no page for each company (`SourceLink`). Last, the Profile's timing advice.
 */
import { useRules } from '@/api/hooks'
import type { LeadDetail } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { Badge } from '@/components/ui/badge'
import { humanise } from '@/lib/format'
import { FactCaption } from './fact-table'
import { FromSearchMark, Section, ShowFirst } from './parts'
import { NOT_KNOWN_YET } from './top-words'
import { LABEL_WORDS, strongestFirst, type TriggerScore } from './words'

/** The Profile's timing advice. The tool can't see when a consultant is appointed. */
function ConsultantNote() {
  const rules = useRules()
  const months = rules.data?.criteria.triggers.consultant_window_months
  if (!months) {
    return null
  }
  return (
    <p className="text-caption text-muted-foreground">
      Best timing is before a consultant is appointed. That is usually within {months} months of the
      project, and the tool can&apos;t see it.
    </p>
  )
}

/** What else counts in the company's favour: the rules' boosters it has. Nothing with none. */
function Boosters({ lead }: { lead: LeadDetail }) {
  const rules = useRules()
  const boosters = lead.facts.boosters
  if (boosters.length === 0) {
    return null
  }
  // The rules' words name each booster; until they are in, its plain name ("Can pay").
  const labels = new Map(
    (rules.data?.criteria.boosters ?? []).map((item) => [item.id, item.label] as const),
  )
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <p className="font-semibold">In its favour</p>
      <ul aria-label="In its favour" className="flex flex-col gap-3">
        {boosters.map((booster, index) => (
          <li key={`${booster.id}-${String(index)}`} className="flex flex-col gap-1">
            <p className="max-w-prose text-pretty">{booster.evidence}</p>
            <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
              <span>{labels.get(booster.id) ?? humanise(booster.id)}</span>
              <SourceLink href={booster.source_url} />
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The rules' two signs that say when to call (choice 40), and their rows' names. */
const WHEN_SIGNS = [
  { id: 'return_to_office', label: 'Return-to-office rule' },
  { id: 'merger_or_takeover', label: 'Merger or takeover' },
] as const

/**
 * When to call (PLAN-V34 T6-3, choice 40): space the company lists for sublease, a fact with its
 * page; and whether the signs above have a return-to-office rule or a merger. Those two are signs
 * the rules already have, so their words and pages are said once, in the list above. A card
 * researched before the sublease question says "Not known yet" for it: the backend sends the newer
 * facts as unknown for every saved card (`NEWER_FACTS` in `fields.py`).
 */
function WhenToCall({ lead }: { lead: LeadDetail }) {
  const sublease = lead.facts.sublease
  const found = new Set<string>(lead.triggers.map((sign) => sign.trigger.id))
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <p className="font-semibold">When to call</p>
      <dl
        aria-label="When to call"
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5"
      >
        {sublease ? (
          <div className="contents">
            <dt className="text-muted-foreground">Space for sublease</dt>
            <dd className="flex min-w-0 flex-col gap-0.5 break-words">
              {sublease.value ? (
                <>
                  <span>{sublease.value}</span>
                  <FactCaption fact={sublease} />
                </>
              ) : (
                NOT_KNOWN_YET
              )}
            </dd>
          </div>
        ) : null}
        {WHEN_SIGNS.map((sign) => (
          <div key={sign.id} className="contents">
            <dt className="text-muted-foreground">{sign.label}</dt>
            <dd>{found.has(sign.id) ? 'Yes, a sign above' : 'None found'}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/**
 * A sign's points as a bar, against the sign with the most. The points rank the signs: they are
 * not points of the score. The words beside it say the number, so a screen reader skips the bar.
 */
function PointsBar({ points, most }: { points: number; most: number }) {
  const width = most > 0 ? Math.min(100, Math.max(0, (points / most) * 100)) : 0
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="relative block h-1.5 w-24 shrink-0 rounded-xs bg-muted">
        <span className="absolute inset-0 block rounded-xs border border-input" />
        <span
          data-slot="sign-points"
          className="absolute inset-y-0 left-0 block rounded-xs bg-muted-foreground/70"
          style={{ width: `${String(width)}%` }}
        />
      </span>
      <span className="text-caption text-muted-foreground tabular-nums">{points} points</span>
    </span>
  )
}

function Sign({ sign, best, most }: { sign: TriggerScore; best: boolean; most: number }) {
  const { trigger, points, from_search: fromSearch } = sign
  return (
    <div className="flex flex-col gap-1">
      {best ? <p className="text-caption font-semibold">Best sign</p> : null}
      <p className="max-w-prose text-pretty">{trigger.what_happened}</p>
      <PointsBar points={points} most={most} />
      <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
        <span>{trigger.date ?? 'Date not known'}</span>
        <Badge variant="outline">{LABEL_WORDS[trigger.label] ?? trigger.label}</Badge>
        <SourceLink href={trigger.source_url} />
        {fromSearch ? <FromSearchMark /> : null}
      </p>
    </div>
  )
}

export function SignsSection({ lead }: { lead: LeadDetail }) {
  const signs = strongestFirst(lead.triggers)
  const most = Math.max(0, ...signs.map((sign) => sign.points))
  return (
    <Section title="Signs of an office change">
      {signs.length === 0 ? (
        <p className="text-muted-foreground">No sign that counts was found.</p>
      ) : (
        <ShowFirst
          items={signs}
          label="Signs of an office change"
          keyOf={({ trigger }, index) => `${trigger.id}-${String(index)}`}
          render={(sign, index) => <Sign sign={sign} best={index === 0} most={most} />}
        />
      )}
      <WhenToCall lead={lead} />
      <Boosters lead={lead} />
      <ConsultantNote />
    </Section>
  )
}
