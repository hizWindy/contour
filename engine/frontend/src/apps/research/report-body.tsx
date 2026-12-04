/**
 * A finished report (PLAN-V29 T3-3, choice 16): core's `CompanyReport`, as the lead card shows the
 * same things ("Same thing, same look"), with its parts (`Section`, `ShowFirst`).
 *
 * - **First, the answer:** the result's one badge, the tier line (tier, score, how sure), the
 *   summary, why the research left the company out if it did, the AI-made mark (PLAN-V31 T2-5),
 *   and when, who and what it cost. A report older than the days a report stays fresh says how old
 *   it is. Nobody edits a report, so its mark stays the AI's.
 * - **Then the work:** Why now, the signs (strongest first, each with its date, points and page),
 *   the facts (each with where it came from, how sure, and its page) and what each source said.
 *   On a laptop the facts sit beside the rest, so the numbers are in view while the story is read.
 *
 * Every text came from Claude or a web page, so all of it is plain text, and every link goes
 * through `SourceLink`.
 */
import { CircleMinus, Flag } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type {
  CompanyReport,
  ReportFact,
  ReportFinding,
  ReportOut,
  ReportSign,
  ReportWhyNow,
} from '@/api/types'
import { FromSearchMark, Section, ShowFirst } from '@/apps/lead-finder/lead/card/parts'
import { CONFIDENCE_WORDS } from '@/apps/lead-finder/lead/card/words'
import { AiMadeMark } from '@/components/ai-working'
import { ResultBadge } from '@/components/result-badge'
import { SourceLink } from '@/components/source-link'
import { TierLine } from '@/components/tier-mark'
import { Badge } from '@/components/ui/badge'
import { formatMoney } from '@/lib/money'
import { historyHref } from './params'
import {
  ageInDays,
  ASK,
  CERTAINTY_WORDS,
  costWords,
  DATE_NOT_KNOWN,
  DEEP_WORDS,
  doneLine,
  FACTS,
  FINDINGS,
  FINDINGS_NOTE,
  FROM,
  FROM_MEMORY,
  historyWords,
  LEFT_OUT,
  LIKELY_NEXT,
  MISSING,
  NO_FACT,
  NO_FINDINGS,
  NO_QUESTION,
  NO_SIGN,
  NOT_WRITTEN,
  NOTHING_KEY,
  olderReportWords,
  pointsWords,
  SIGNS,
  SIZE,
  SOURCE_WORDS,
  STRENGTH_WORDS,
  THIN_LEAD,
  THIN_LEAD_NEXT,
  WHEN,
  WHY_NOW,
} from './words'

/** Quiet words under a line, joined with a dot. */
function Meta({ children }: { children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
      {children}
    </p>
  )
}

/** One row: a short label, and the line beside it (under it on a phone). */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-caption text-muted-foreground sm:pt-0.5">{label}</dt>
      <dd className="max-w-prose min-w-0">{children}</dd>
    </div>
  )
}

function WhyNowSection({ why }: { why: ReportWhyNow | null | undefined }) {
  if (!why) {
    return (
      <Section title={WHY_NOW}>
        <p className="max-w-prose text-muted-foreground">{NOT_WRITTEN}</p>
      </Section>
    )
  }
  const ask = why.ask ?? []
  const missing = why.missing ?? []
  const links = why.links ?? []
  return (
    <Section title={WHY_NOW} aside={why.confidence ? CONFIDENCE_WORDS[why.confidence] : undefined}>
      {why.confidence === 'low' ? (
        <p className="flex max-w-prose items-start gap-2">
          <Flag aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-review" />
          <span>
            <span className="font-semibold">{THIN_LEAD}</span> {THIN_LEAD_NEXT}
          </span>
        </p>
      ) : null}
      {why.reason ? <p className="max-w-prose text-body">{why.reason}</p> : null}
      {why.likely_next ? (
        <p className="max-w-prose text-body">
          <span className="font-semibold">{LIKELY_NEXT}</span>
          {why.likely_next}
        </p>
      ) : null}
      {links.length > 0 ? (
        <Meta>
          <span>{FROM}</span>
          {links.map((link) => (
            <SourceLink key={link} href={link} />
          ))}
        </Meta>
      ) : null}
      <dl className="flex flex-col gap-3">
        {why.when ? <Row label={WHEN}>{why.when}</Row> : null}
        {why.size ? <Row label={SIZE}>{why.size}</Row> : null}
        <Row label={MISSING}>{missing.length > 0 ? `${missing.join('; ')}.` : NOTHING_KEY}</Row>
        <Row label={ASK}>
          {ask.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {ask.map((question) => (
                <li key={question}>&ldquo;{question}&rdquo;</li>
              ))}
            </ul>
          ) : (
            <span className="text-muted-foreground">{NO_QUESTION}</span>
          )}
        </Row>
      </dl>
    </Section>
  )
}

function SignsSection({ signs }: { signs: readonly ReportSign[] }) {
  // Strongest first. Equal points keep the order the research gave.
  const sorted = [...signs].sort((a, b) => b.points - a.points)
  return (
    <Section title={SIGNS}>
      {sorted.length === 0 ? (
        <p className="text-muted-foreground">{NO_SIGN}</p>
      ) : (
        <ShowFirst
          items={sorted}
          label={SIGNS}
          keyOf={(sign, index) => `${sign.kind}-${String(index)}`}
          render={(sign) => (
            <div className="flex flex-col gap-1">
              <p className="max-w-prose">{sign.what_happened}</p>
              <Meta>
                <span>{sign.date ?? DATE_NOT_KNOWN}</span>
                {/* A sign's name can be long ("Big new contract or project award that means a
                    large increase in office staff"): it wraps inside the badge, which grows
                    taller, so a phone shows all of it (the PLAN-V29 M1 browser check). */}
                <Badge
                  variant="outline"
                  className="h-auto min-h-6 py-px text-left break-words whitespace-normal"
                >
                  {sign.label}
                </Badge>
                {sign.strength ? <span>{STRENGTH_WORDS[sign.strength]}</span> : null}
                <span>{pointsWords(sign.points)}</span>
                {sign.source !== 'web' ? <span>{SOURCE_WORDS[sign.source]}</span> : null}
                {sign.source_url ? <SourceLink href={sign.source_url} /> : null}
                {sign.checked ? null : <FromSearchMark />}
              </Meta>
            </div>
          )}
        />
      )}
    </Section>
  )
}

function FactsSection({ facts }: { facts: readonly ReportFact[] }) {
  return (
    <Section title={FACTS}>
      {facts.length === 0 ? (
        <p className="text-muted-foreground">{NO_FACT}</p>
      ) : (
        <dl className="flex flex-col gap-3">
          {facts.map((fact) => (
            <div key={fact.key} className="flex flex-col gap-0.5">
              <dt className="text-caption text-muted-foreground">{fact.label}</dt>
              <dd className="flex flex-col gap-0.5">
                <span className="font-semibold text-foreground">{fact.value}</span>
                <Meta>
                  <span>{SOURCE_WORDS[fact.source]}</span>
                  {fact.certainty ? <span>{CERTAINTY_WORDS[fact.certainty]}</span> : null}
                  {fact.source_date ? <span>{fact.source_date}</span> : null}
                  {fact.source_url ? <SourceLink href={fact.source_url} /> : null}
                </Meta>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Section>
  )
}

function FindingsSection({ findings }: { findings: readonly ReportFinding[] }) {
  return (
    <Section title={FINDINGS}>
      {findings.length === 0 ? (
        <p className="text-muted-foreground">{NO_FINDINGS}</p>
      ) : (
        <>
          <p className="text-caption text-muted-foreground">{FINDINGS_NOTE}</p>
          <ShowFirst
            items={findings}
            label={FINDINGS}
            keyOf={(finding, index) => `${finding.url}-${String(index)}`}
            render={(finding) => (
              <div className="flex flex-col gap-1">
                <p className="max-w-prose">{finding.text}</p>
                <Meta>
                  <span>{finding.angle}</span>
                  {finding.published ? <span>{finding.published}</span> : null}
                  {finding.from_memory ? <span>{FROM_MEMORY}</span> : null}
                  <SourceLink href={finding.url} />
                </Meta>
              </div>
            )}
          />
        </>
      )}
    </Section>
  )
}

/** The answer first: the result, the tier line, the summary, and when and what it cost. */
function Headline({ row, body, now }: { row: ReportOut; body: CompanyReport; now?: Date }) {
  return (
    <section aria-label={body.result_label} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-ui">
        <ResultBadge result={body.result} />
        <TierLine tier={body.tier} score={body.score} confidence={body.why_now?.confidence} />
      </div>
      {body.summary ? (
        <p className="max-w-prose text-body text-foreground">{body.summary}</p>
      ) : null}
      {body.left_out ? (
        <p className="flex max-w-prose items-start gap-2 text-ui text-foreground">
          <CircleMinus
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          />
          <span>
            <span className="font-semibold">{`${LEFT_OUT}: `}</span>
            {body.left_out}
          </span>
        </p>
      ) : null}
      <AiMadeMark />
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted-foreground">
        <span>
          {[
            doneLine(row),
            costWords(formatMoney(row.cost_usd)),
            row.style === 'deep' ? DEEP_WORDS : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </span>
        {/* Older reports stay in the company's history (choice 19): the list, by its name. */}
        <Link
          to={historyHref(row.company)}
          className="rounded-sm text-link underline-offset-4 hover:underline"
        >
          {historyWords(row.company)}
        </Link>
      </p>
      {row.fresh ? null : (
        <p className="text-ui text-muted-foreground">
          {olderReportWords(ageInDays(row.finished_at, now))}
        </p>
      )}
    </section>
  )
}

export function ReportBody({
  row,
  body,
  now,
}: {
  row: ReportOut
  body: CompanyReport
  now?: Date
}) {
  return (
    <div className="flex flex-col gap-6">
      <Headline row={row} body={body} now={now} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <WhyNowSection why={body.why_now} />
          <SignsSection signs={body.signs ?? []} />
          <FindingsSection findings={body.findings ?? []} />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <FactsSection facts={body.facts ?? []} />
        </div>
      </div>
    </div>
  )
}
