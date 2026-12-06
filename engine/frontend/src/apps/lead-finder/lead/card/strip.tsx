/**
 * The strip (PLAN-V34 T4-2, choice 25): the lead's five key numbers in one tile above the tabs, so
 * they stay in view while a person switches tabs. It isn't sticky. Each number has a home tab that
 * says more; the strip repeats only these five, as a summary (choice 27).
 *
 * 1. **Score:** "B · 67" big, the confidence and what the tier asks for, a bar from 0 to 100 with
 *    the rules' tier lines (from the lead's `tiers`, never typed in here), the points the
 *    dampeners took off as a dashed piece ("It was 77, Tier A, before the dampener took off 10."),
 *    what changed, and why the confidence is what it is. An excluded lead isn't scored.
 * 2. **Staff in the city:** the number and its source, the staff in 2 years, and Check when the
 *    sources disagree, with the other count.
 * 3. **Growth in 12 months:** the change, Core Signal's months as a small line, and "94 to 128 ·
 *    Core Signal".
 * 4. **Office:** one size, picked in the order the quick view used (`officeSize`), the size needed
 *    in 2 years, and confirmed or estimated.
 * 5. **Talk to first:** the name and job title, the role to ask for, and "4 people to call →",
 *    which opens Who to call.
 *
 * A missing value says "Not known yet". The tile folds by the room it has (a container query):
 * five columns on a laptop, two in Results' side panel, one on a phone.
 */
import { Flag } from 'lucide-react'
import type { ReactNode } from 'react'
import type { LeadDetail, Tier } from '@/api/types'
import { GrowthSparkline } from '@/components/growth/growth-line'
import { growthOfLead, linePoints } from '@/components/growth/growth-words'
import { Button } from '@/components/ui/button'
import { formatM2, formatNumber, pluralise } from '@/lib/format'
import { CONFIDENCE_LABELS, isTier, TIER_ACTIONS, TIER_LABELS } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { changeWords, clamp, dampenedWords, NOT_KNOWN_YET, officeSize } from './top-words'
import { activeExclusion, CHANGE_MARKS } from './v16-words'
import { peopleToCall, SOURCE_WORDS, sourceOf, sourceWord } from './words'

const TIER_IDS = ['c', 'b', 'a'] as const

/** One of the five: a label, then its value and lines. A `dl` group, so a screen reader pairs them. */
function Tile({
  label,
  slot,
  className,
  children,
}: {
  label: string
  slot: string
  className?: string
  children: ReactNode
}) {
  return (
    <div data-slot={slot} className={cn('flex min-w-0 flex-col gap-1.5 bg-card p-4', className)}>
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-col gap-1">{children}</dd>
    </div>
  )
}

/** A tile's number or name: 24px, the size of a page title. */
function Value({ children }: { children: ReactNode }) {
  return (
    <span className="text-title font-semibold text-balance break-words tabular-nums">
      {children}
    </span>
  )
}

function NotKnown() {
  return <span className="text-title text-muted-foreground">{NOT_KNOWN_YET}</span>
}

function Quiet({ children }: { children: ReactNode }) {
  return <span className="text-caption text-pretty text-muted-foreground">{children}</span>
}

function Dot() {
  return (
    <span aria-hidden="true" className="text-muted-foreground">
      ·
    </span>
  )
}

/**
 * The score from 0 to 100: the score filled in, the points the dampeners took off as a dashed
 * piece after it, and a line at each tier's lowest score with its letter under it. The words
 * beside it say the same, so a screen reader skips the drawing.
 */
function ScoreBar({ lead }: { lead: LeadDetail }) {
  const score = clamp(lead.score)
  const before = clamp(lead.score_before_dampeners ?? lead.score)
  const tiers = lead.tiers
  const lines = tiers ? TIER_IDS.map((id) => ({ id, at: clamp(tiers[id]) })) : []
  return (
    <span aria-hidden="true" data-slot="score-bar" className="mt-1 flex flex-col gap-1">
      <span className="relative block h-1.5 rounded-xs bg-muted">
        <span className="absolute inset-0 block rounded-xs border border-input" />
        <span
          data-slot="score-done"
          className="absolute inset-y-0 left-0 block rounded-xs bg-muted-foreground/70"
          style={{ width: `${String(score)}%` }}
        />
        {before > score ? (
          <span
            data-slot="score-dampened"
            className="absolute inset-y-0 block rounded-xs border border-dashed border-muted-foreground"
            style={{ left: `${String(score)}%`, width: `${String(before - score)}%` }}
          />
        ) : null}
        {lines.map((line) => (
          <span
            key={line.id}
            data-slot="tier-line"
            data-tier={line.id}
            className="absolute -inset-y-1 block w-0.5 bg-foreground ring-2 ring-card"
            style={{ left: `calc(${String(line.at)}% - 1px)` }}
          />
        ))}
      </span>
      {lines.length > 0 ? (
        <span className="relative block h-4 text-caption text-muted-foreground">
          {lines.map((line) => (
            <span
              key={line.id}
              className="absolute top-0 -translate-x-1/2 leading-none"
              style={{ left: `${String(line.at)}%` }}
            >
              {TIER_LABELS[line.id.toUpperCase() as Tier]}
            </span>
          ))}
        </span>
      ) : null}
    </span>
  )
}

function ScoreTile({ lead, className }: { lead: LeadDetail; className?: string }) {
  if (activeExclusion(lead)) {
    // An excluded lead isn't scored: the warning above says why, with its Override.
    return (
      <Tile label="Score" slot="strip-score" className={className}>
        <span className="text-title text-muted-foreground">Not scored</span>
        <Quiet>It is left out, so the rules don&apos;t score it.</Quiet>
      </Tile>
    )
  }
  const tier = isTier(lead.tier) ? lead.tier : null
  const confidence = lead.confidence ? `${CONFIDENCE_LABELS[lead.confidence]} confidence` : null
  const change = lead.what_changed
  const mark = change ? CHANGE_MARKS[change.kind] : null
  const ChangeIcon = mark?.icon
  const dampened = dampenedWords(lead)
  const tiers = lead.tiers
  return (
    <Tile label="Score" slot="strip-score" className={className}>
      <span data-slot="tier-headline" className="flex flex-col gap-0.5">
        <span className="flex flex-wrap items-baseline gap-x-2 text-display font-semibold tabular-nums">
          {tier ? (
            <>
              <span className="sr-only">Tier </span>
              <span>{TIER_LABELS[tier]}</span>
              <Dot />
              <span className="sr-only">, score </span>
            </>
          ) : (
            <span className="sr-only">Score </span>
          )}
          <span>{lead.score}</span>
          <span className="sr-only">. </span>
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2 text-ui">
          <span>{confidence ?? 'Confidence not rated'}</span>
          <Dot />
          <span className="text-muted-foreground">{tier ? TIER_ACTIONS[tier] : 'No tier yet'}</span>
        </span>
      </span>
      <ScoreBar lead={lead} />
      {tiers ? (
        <span className="sr-only">
          {`Tier C from ${String(tiers.c)}, B from ${String(tiers.b)}, A from ${String(tiers.a)}.`}
        </span>
      ) : null}
      {dampened ? <Quiet>{dampened}</Quiet> : null}
      {change && mark && ChangeIcon ? (
        <span className="mt-1 flex items-start gap-1.5 text-ui">
          <ChangeIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="sr-only">What changed: {mark.word}. </span>
          <span className="text-pretty">{change.text}</span>
        </span>
      ) : null}
      {lead.confidence_why ? <Quiet>{lead.confidence_why}</Quiet> : null}
    </Tile>
  )
}

/** "Check. Claude says about 60.": the other source's count, when the sources disagree. */
function CheckLine({ words }: { words: string }) {
  return (
    <span
      data-slot="strip-check"
      className="mt-1 flex w-fit items-start gap-1.5 rounded-md border border-review bg-review-soft px-2 py-1 text-caption text-review-ink"
    >
      <Flag aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>
        <span className="font-semibold">Check.</span> {words}
      </span>
    </span>
  )
}

function StaffTile({ lead, className }: { lead: LeadDetail; className?: string }) {
  const facts = lead.facts
  const city = typeof facts.city.value === 'string' ? facts.city.value.trim() : ''
  const staff = typeof facts.staff_in_city.value === 'number' ? facts.staff_in_city.value : null
  const projected =
    lead.headcount?.projected ??
    (typeof facts.staff_projected.value === 'number' ? facts.staff_projected.value : null)
  const entry = sourceOf(lead, 'staff_in_city')
  const other = entry?.others[0]
  return (
    <Tile
      label={city ? `Staff in ${city}` : 'Staff in the city'}
      slot="strip-staff"
      className={className}
    >
      {staff === null ? <NotKnown /> : <Value>{formatNumber(staff)}</Value>}
      {staff !== null ? (
        <Quiet>
          {`From ${sourceWord(lead, 'staff_in_city')}`}
          {facts.staff_from_linkedin ? ', on LinkedIn' : ''}
        </Quiet>
      ) : null}
      {projected !== null ? (
        <span className="text-ui">About {formatNumber(projected)} in 2 years</span>
      ) : null}
      {entry?.conflict ? (
        <CheckLine
          words={
            other
              ? `${SOURCE_WORDS[other.source]} says ${other.value}.`
              : 'The sources disagree on the staff.'
          }
        />
      ) : null}
    </Tile>
  )
}

function GrowthTile({ lead, className }: { lead: LeadDetail; className?: string }) {
  const growth = growthOfLead(lead)
  const numbers = growth?.state === 'numbers' ? growth.numbers : null
  const change = numbers?.headcount_change_12m ?? null
  const points = numbers ? linePoints(numbers.headcount_line) : []
  const before = numbers?.headcount_12m_ago ?? null
  const now = numbers?.headcount_now ?? null
  return (
    <Tile label="Growth in 12 months" slot="strip-growth" className={className}>
      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {change === null ? <NotKnown /> : <Value>{changeWords(change)}</Value>}
        {points.length >= 2 ? (
          <GrowthSparkline points={points} className="h-9 w-24 shrink-0" />
        ) : null}
      </span>
      {numbers ? (
        <Quiet>
          {now === null
            ? numbers.source_name
            : before === null
              ? `${formatNumber(now)} now · ${numbers.source_name}`
              : `${formatNumber(before)} to ${formatNumber(now)} · ${numbers.source_name}`}
        </Quiet>
      ) : growth?.state === 'failed' ? (
        <Quiet>Core Signal couldn&apos;t be read this time.</Quiet>
      ) : growth?.state === 'none' ? (
        <Quiet>No numbers from Core Signal.</Quiet>
      ) : null}
    </Tile>
  )
}

function OfficeTile({ lead, className }: { lead: LeadDetail; className?: string }) {
  const size = officeSize(lead)
  const needed = lead.space?.projected_m2 ?? null
  return (
    <Tile label="Office" slot="strip-office" className={className}>
      {size ? <Value>{formatM2(size.m2, size.estimated)}</Value> : <NotKnown />}
      {size ? (
        <Quiet>
          {size.estimated ? 'Estimated' : 'Confirmed'}
          {size.source ? `, from ${size.source}` : ''}
        </Quiet>
      ) : null}
      {needed !== null ? (
        <span className="text-ui">About {formatNumber(needed)} m² needed in 2 years</span>
      ) : null}
    </Tile>
  )
}

function TalkTile({
  lead,
  onOpenWho,
  className,
}: {
  lead: LeadDetail
  onOpenWho?: () => void
  className?: string
}) {
  const people = peopleToCall(lead)
  const first = people[0]
  return (
    <Tile label="Talk to first" slot="strip-talk" className={className}>
      {first ? <Value>{first.name}</Value> : <NotKnown />}
      {first?.title ? <span className="text-ui">{first.title}</span> : null}
      {lead.contact_role ? <Quiet>Role to ask for: {lead.contact_role}</Quiet> : null}
      {onOpenWho ? (
        <Button
          type="button"
          variant="link"
          className="h-auto w-fit p-0 text-ui touch:min-h-11"
          onClick={onOpenWho}
        >
          {people.length > 0
            ? `${pluralise(people.length, 'person', 'people')} to call →`
            : 'Who to call →'}
        </Button>
      ) : null}
    </Tile>
  )
}

export interface StripProps {
  lead: LeadDetail
  /** Opens the Who to call tab. Without it, the Talk to first tile has no link. */
  onOpenWho?: () => void
}

export function Strip({ lead, onOpenWho }: StripProps) {
  return (
    <section aria-label="Key numbers" data-slot="strip" className="@container">
      {/* 1px lines between the tiles: the gap shows the border colour behind them. */}
      <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border @lg:grid-cols-2 @4xl:grid-cols-6">
        <ScoreTile lead={lead} className="@lg:col-span-2" />
        <StaffTile lead={lead} />
        <GrowthTile lead={lead} />
        <OfficeTile lead={lead} />
        <TalkTile lead={lead} onOpenWho={onOpenWho} />
      </dl>
    </section>
  )
}
