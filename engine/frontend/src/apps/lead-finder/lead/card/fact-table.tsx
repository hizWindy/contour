/**
 * The lead card's facts, each with how sure it is and where it came from, in a table: the Facts
 * tab has most of them, and Size and office has the staff and the office's own (PLAN-V34 T4-4).
 * Above a table, a flag for each fact where two sources disagree.
 *
 * A table has two columns, the fact's name and what is known: the value, then how sure it is and
 * its source, on one line when there is room. So it fits a card in a tab's column at 1440, in
 * Results' side panel and on a phone, with nothing past the card's edge.
 *
 * A fact shown on its own, under a heading, has its page under it instead (`FactCaption`).
 */
import { Flag } from 'lucide-react'
import type { ReactNode } from 'react'
import type { LeadDetail } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { Badge } from '@/components/ui/badge'
import { formatDate } from '@/lib/format'
import { LABEL_WORDS, SOURCE_WORDS, type Fact, type FactSource } from './words'

/**
 * Under a fact shown on its own, like who runs the tender: the day of its page, how sure it is,
 * and the page, the way a sign shows its own (PLAN-V34 T6-3). Nothing for a fact that isn't known.
 */
export function FactCaption({ fact }: { fact: Fact }) {
  if (fact.value === null) {
    return null
  }
  return (
    <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
      {fact.source_date ? <span>{formatDate(fact.source_date)}</span> : null}
      {fact.label ? <Badge variant="outline">{LABEL_WORDS[fact.label] ?? fact.label}</Badge> : null}
      {fact.source_url ? <SourceLink href={fact.source_url} /> : null}
    </p>
  )
}

/**
 * A table of facts. It fits its card; anything wider, like a long link, scrolls inside the card
 * instead of widening the page. `relative` keeps the links' hidden screen-reader words inside this
 * box too.
 */
export function FactTable({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div data-slot="fact-table" className="relative -mx-1 overflow-x-auto px-1">
      <table className="w-full text-ui">
        <caption className="sr-only">{caption}</caption>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

/** One row of a fact table that isn't a single fact, like the size and worth of the job. */
export function PlainRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr className="border-b last:border-0">
      <th
        scope="row"
        className="py-2 pr-4 text-left align-baseline font-semibold sm:whitespace-nowrap"
      >
        {label}
      </th>
      <td className="py-2 align-baseline">{children}</td>
    </tr>
  )
}

/** How sure a known fact is (its label) and where it came from (the source and its page). */
function FactMeta({ fact, entry }: { fact: Fact; entry?: FactSource }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {fact.label ? <Badge variant="outline">{LABEL_WORDS[fact.label] ?? fact.label}</Badge> : null}
      <span className="text-muted-foreground">{SOURCE_WORDS[entry?.used ?? 'claude']}</span>
      {fact.source_url ? <SourceLink href={fact.source_url} /> : null}
    </span>
  )
}

/** What another source says about the same thing: "Property Daily says Level 9, Terrace Tower". */
export interface OtherSays {
  /** Who says it, like "Property Daily". */
  who: string
  value: string
  url: string | null
}

/**
 * One fact: its value, how sure it is, and where it came from. `entry` is what the backend says
 * about the source when it isn't plainly Claude's web research: the source that was used, what
 * the other sources said, and nothing more (the flag is shown above the table). `also` adds what
 * another part of the card says, like the property record's office beside the research's building.
 */
export function FactRow({
  label,
  value,
  fact,
  entry,
  also = [],
}: {
  label: string
  value: ReactNode
  fact: Fact
  entry?: FactSource
  also?: readonly OtherSays[]
}) {
  const others: OtherSays[] = [
    ...(entry?.others ?? []).map((other) => ({
      who: SOURCE_WORDS[other.source],
      value: other.value,
      url: other.url,
    })),
    ...also,
  ]
  return (
    <PlainRow label={label}>
      <div className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0 break-words">{value}</span>
          {fact.value !== null ? <FactMeta fact={fact} entry={entry} /> : null}
        </div>
        {others.map((other) => (
          <span
            key={`${other.who}-${other.value}`}
            className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground"
          >
            <span>{`${other.who} says ${other.value}`}</span>
            {other.url ? <SourceLink href={other.url} /> : null}
          </span>
        ))}
      </div>
    </PlainRow>
  )
}

/**
 * The places where two sources disagree about `facts`: a flag for a person to check, never a
 * decision. The values themselves are in the table, next to the one the rules used.
 */
export function SourceFlags({
  lead,
  facts,
}: {
  lead: LeadDetail
  facts: readonly FactSource['fact'][]
}) {
  const flags = lead.fact_sources.flatMap((entry) =>
    entry.conflict && facts.includes(entry.fact) ? [entry.conflict] : [],
  )
  if (flags.length === 0) {
    return null
  }
  return (
    <ul aria-label="Sources that disagree" className="flex flex-col gap-2">
      {flags.map((flag) => (
        <li
          key={flag}
          className="flex items-start gap-2 rounded-md border border-review bg-review-soft px-3 py-2 text-review-ink"
        >
          <Flag aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-semibold">Check.</span> {flag}
          </span>
        </li>
      ))}
    </ul>
  )
}
