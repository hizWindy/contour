/**
 * The Why now section (PLAN-V12 D1), first on the Why call now tab: why call this company now.
 *
 * Claude's reason and likely next step come first, with the notes they rest on. Then the lines
 * code worked out from the facts: When (with the years at the address) and Missing. Each estimate
 * says "estimated" and shows its working. How sure we are sits next to the title; Low is a thin
 * lead, and the card says to check the sources first. Since PLAN-V34 T4-4, Why now's size line is
 * on Size and office, its questions to ask on Who to call, and its model and prompt in the score's
 * small print, so each is said once.
 *
 * Every text came from Claude or a web page, so all of it is plain text, and every link goes
 * through `SourceLink`.
 */
import { Cpu, Flag } from 'lucide-react'
import type { ReactNode } from 'react'
import type { LeadDetail } from '@/api/types'
import { WRITTEN_BY_AI } from '@/components/ai-working'
import { SourceLink } from '@/components/source-link'
import { formatDate, melbourneDate } from '@/lib/format'
import { Section } from './parts'
import { hasOffice } from './v16-words'
import { CONFIDENCE_WORDS, officeLine, whyNotWritten, type WhyNow } from './words'

/** One row: a short label, and the line beside it (under it on a phone). */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-caption text-muted-foreground sm:pt-0.5">{label}</dt>
      <dd className="max-w-prose min-w-0">{children}</dd>
    </div>
  )
}

/** A line code wrote, with the page it rests on. Its text says "estimated" when it is one. */
export function WhyLine({ line }: { line: WhyNow['when'] | WhyNow['size'] }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span>{line.text}</span>
      {line.source_url ? (
        <span className="text-caption text-muted-foreground">
          <SourceLink href={line.source_url} />
        </span>
      ) : null}
    </span>
  )
}

export function WhyNowSection({ lead }: { lead: LeadDetail }) {
  const why = lead.why_now
  if (!why) {
    // The years at the address weigh in the score (PLAN-V11 B5), so a lead without a Why now
    // says them here instead of a When line, unless the property record has the office.
    return (
      <Section title="Why now">
        <p className="max-w-prose text-muted-foreground">
          Not written for this lead: {whyNotWritten(lead)}
        </p>
        {hasOffice(lead.office) ? null : (
          <p className="max-w-prose text-body">
            <span className="font-semibold">Office: </span>
            {officeLine(lead, melbourneDate())}
          </p>
        )}
      </Section>
    )
  }
  return (
    <Section title="Why now" aside={CONFIDENCE_WORDS[why.confidence]}>
      {why.confidence === 'low' ? (
        <p className="flex max-w-prose items-start gap-2">
          <Flag aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-review" />
          <span>
            <span className="font-semibold">Thin lead:</span> check the sources before you call.
          </span>
        </p>
      ) : null}
      {why.reason ? (
        <p className="max-w-prose text-body">{why.reason}</p>
      ) : (
        <p className="max-w-prose text-muted-foreground">
          The check removed Claude&apos;s reason. What it removed is listed below.
        </p>
      )}
      {why.likely_next ? (
        <p className="max-w-prose text-body">
          <span className="font-semibold">Likely next: </span>
          {why.likely_next}
        </p>
      ) : null}
      {why.links.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
          <span>From</span>
          {why.links.map((link) => (
            <SourceLink key={link} href={link} />
          ))}
        </p>
      ) : null}
      <dl className="flex flex-col gap-3">
        <Row label="When">
          <WhyLine line={why.when} />
        </Row>
        <Row label="Missing">
          {why.missing.length > 0 ? `${why.missing.join('; ')}.` : 'Nothing key.'}
        </Row>
      </dl>
      {why.dropped.length > 0 ? (
        <div className="flex flex-col gap-1 text-caption text-muted-foreground">
          <p>Removed by the check:</p>
          <ul className="list-disc pl-5">
            {why.dropped.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="flex items-start gap-1.5 text-caption text-muted-foreground">
        <Cpu aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <span className="text-pretty">
          {`${WRITTEN_BY_AI} on ${formatDate(why.written_at)}, US$${Number(why.cost_usd).toFixed(2)}.`}{' '}
          Code wrote When and Missing from the facts.
        </span>
      </p>
    </Section>
  )
}
