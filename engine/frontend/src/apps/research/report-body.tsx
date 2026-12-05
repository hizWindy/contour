/**
 * A finished report, read as a brief (PLAN-V32 T3-4, choices 25 to 31). It answers one question:
 * "Should I call them, and can Contour win the job?" Headings and thin lines, with two boxes only:
 * the answer row and the side panel. The pure part is `report-brief.ts`.
 *
 * 1. **The answer row** (one box, two halves): the result's badge, which keeps Contour's word, and
 *    the plain verdict ("Worth a call now"), then one sentence and the pages it rests on. Under
 *    it, where PLAN-V31 put them: the AI-made mark, the cost, the company's other reports, and
 *    how old an older report is. Beside it, the likely project: the size and value in one line,
 *    and how it was worked out, from the score's own numbers, so the lead card and the report
 *    agree.
 * 2. **A report saved before PLAN-V32** says so in one quiet line (choice 30): its missing parts
 *    show "Not found".
 * 3. **The left column** (about 60%): Who they are, How they'd buy a fit-out (6 rows, each found
 *    or "Not found", never left out), and What changed (the dated signs, newest first).
 * 4. **The side panel** (about 40%, `report-side.tsx`): Who to call, Growth and In HubSpot. Under
 *    1280px (a phone, a tablet, a small laptop with the menu open) it moves under the answer row,
 *    and the columns stack (choice 32): at 1024px the fit-out rows were too narrow to read. The
 *    code puts it there too, not only the screen (`WIDE`), so Tab and a screen reader meet the
 *    parts in the order the eye does at every width.
 * 5. **The bottom:** Not known yet (Why now's "missing"), then How we scored it (the result, tier,
 *    score, how sure, each sign's points, and the boosters and dampeners) and All sources (the
 *    facts and what each source said), side by side and closed.
 *
 * Lead Finder words (tier, score, points) stay in How we scored it (choice 29's "no Lead Finder
 * words up front"). Every text came from Claude or a web page, so all of it is plain text, and
 * every link goes through `SourceLink` or `safeHref`.
 */
import { ChevronDown, Flag, Info } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import type { CompanyReport, ReportFact, ReportFinding, ReportOut, ReportSign } from '@/api/types'
import { FromSearchMark, ShowFirst } from '@/apps/lead-finder/lead/card/parts'
import { STRENGTH_WORDS as DAMPENER_WORDS } from '@/apps/lead-finder/lead/card/v16-words'
import { AiMadeMark } from '@/components/ai-working'
import { ResultBadge } from '@/components/result-badge'
import { SourceLink } from '@/components/source-link'
import { TierLine } from '@/components/tier-mark'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { melbourneDate } from '@/lib/format'
import { useMediaQuery } from '@/lib/use-media-query'
import { formatMoney } from '@/lib/money'
import { historyHref } from './params'
import {
  answerOf,
  factValueWords,
  fitoutRows,
  likelyProject,
  notKnownYet,
  whatChanged,
  whenWords,
  whoTheyAre,
  type Answer,
  type FitoutRow,
} from './report-brief'
import { Part, SourceName, SourceNames } from './report-parts'
import { SidePanel } from './report-side'
import {
  ageInDays,
  ANSWER_LABEL,
  CERTAINTY_WORDS,
  costWords,
  DAMPENERS,
  DATE_NOT_KNOWN,
  DEEP_WORDS,
  FACTS,
  FINDINGS,
  FINDINGS_NOTE,
  FITOUT_TITLE,
  FROM_MEMORY,
  historyWords,
  IN_FAVOUR,
  LIKELY_PROJECT,
  NO_FACT,
  NO_FINDINGS,
  NO_SIGN,
  NOT_FOUND,
  NOT_KNOWN_YET,
  NOTHING_CHANGED,
  olderReportWords,
  pointsWords,
  RESEARCH_AGAIN_TO_ADD,
  SCORED_TITLE,
  SIGNS,
  SIZE_NOT_KNOWN,
  SOURCE_WORDS,
  SOURCES_TITLE,
  STRENGTH_WORDS,
  THIN_LEAD,
  THIN_LEAD_NEXT,
  WHAT_CHANGED,
  WHO_THEY_ARE,
} from './words'

/** Quiet words under a line, side by side. */
function Meta({ children }: { children: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
      {children}
    </p>
  )
}

// --- The answer row ------------------------------------------------------------------------------

/**
 * Under the answer, where PLAN-V31 put them (choice 28, TBC at the look): the AI-made mark (T2-5),
 * what the research cost, and the company's other reports. Who researched it and when is in the
 * header's line, said once.
 */
function MadeLine({ row }: { row: ReportOut }) {
  const cost = [costWords(formatMoney(row.cost_usd)), row.style === 'deep' ? DEEP_WORDS : '']
    .filter(Boolean)
    .join(' ')
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
      <AiMadeMark />
      {cost ? <span>{cost}</span> : null}
      {/* Older reports stay in the company's history (PLAN-V29 choice 19): the list, by name. */}
      <Link
        to={historyHref(row.company)}
        className="rounded-sm text-link underline-offset-4 hover:underline"
      >
        {historyWords(row.company)}
      </Link>
    </p>
  )
}

function AnswerRow({
  row,
  body,
  answer,
  today,
  now,
}: {
  row: ReportOut
  body: CompanyReport
  answer: Answer
  today: string
  now?: Date
}) {
  const project = likelyProject(body.size, today)
  return (
    <section
      aria-label={ANSWER_LABEL}
      data-slot="report-answer"
      className="grid rounded-lg border bg-card text-card-foreground lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
    >
      <div className="flex min-w-0 flex-col gap-2 p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <ResultBadge result={answer.result} />
          <h2 className="text-section font-semibold text-balance text-foreground">
            {answer.verdict}
          </h2>
        </div>
        {answer.sentence ? (
          <p className="max-w-prose text-body text-pretty text-foreground">{answer.sentence}</p>
        ) : null}
        {answer.links.length > 0 ? (
          <Meta>
            {answer.links.slice(0, 3).map((link) => (
              <SourceLink key={link} href={link} />
            ))}
          </Meta>
        ) : null}
        <MadeLine row={row} />
        {row.fresh ? null : (
          <p className="text-ui text-muted-foreground">
            {olderReportWords(ageInDays(row.finished_at, now))}
          </p>
        )}
      </div>
      <div
        data-slot="likely-project"
        className="flex min-w-0 flex-col gap-1 border-t p-5 lg:border-t-0 lg:border-l"
      >
        <p className="text-caption text-muted-foreground">{LIKELY_PROJECT}</p>
        {project ? (
          <>
            <p className="text-section font-semibold text-foreground tabular-nums">
              {project.line}
            </p>
            <p className="text-caption text-pretty text-muted-foreground">{project.how}</p>
            {body.size?.source_url ? (
              <Meta>
                <SourceLink href={body.size.source_url} />
              </Meta>
            ) : null}
          </>
        ) : (
          <p className="text-ui text-muted-foreground">{SIZE_NOT_KNOWN}</p>
        )}
      </div>
    </section>
  )
}

// --- The left column -----------------------------------------------------------------------------

function WhoTheyAre({ points, className }: { points: readonly string[]; className?: string }) {
  return (
    <Part title={WHO_THEY_ARE} className={className}>
      {points.length > 0 ? (
        <ul aria-label={WHO_THEY_ARE} className="flex max-w-prose list-disc flex-col gap-1 pl-5">
          {points.map((point, index) => (
            <li key={`${String(index)}-${point}`} className="text-pretty">
              {point}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{NOT_FOUND}</p>
      )}
    </Part>
  )
}

function Fitout({ rows, className }: { rows: readonly FitoutRow[]; className?: string }) {
  return (
    <Part title={FITOUT_TITLE} className={className}>
      <dl className="flex flex-col divide-y">
        {rows.map((row) => {
          const found = row.lines.length > 0
          return (
            <div
              key={row.id}
              data-row={row.id}
              data-found={found}
              className="grid gap-x-3 gap-y-0.5 py-2 first:pt-0 last:pb-0 sm:grid-cols-[8rem_minmax(0,1fr)_auto]"
            >
              <dt className="text-caption text-muted-foreground sm:pt-0.5">{row.label}</dt>
              <dd className="flex min-w-0 flex-col gap-0.5">
                {found ? (
                  <>
                    {row.lines.map((line, index) => (
                      <p key={`${String(index)}-${line}`} className="text-pretty text-foreground">
                        {line}
                      </p>
                    ))}
                    {row.note ? (
                      <p className="text-caption text-pretty text-muted-foreground">{row.note}</p>
                    ) : null}
                  </>
                ) : (
                  <p className="text-muted-foreground">{NOT_FOUND}</p>
                )}
              </dd>
              {found && row.sources.length > 0 ? (
                <dd className="min-w-0 sm:max-w-40 sm:pt-0.5 sm:text-right">
                  <SourceNames sources={row.sources} className="sm:items-end" />
                </dd>
              ) : null}
            </div>
          )
        })}
      </dl>
    </Part>
  )
}

function WhatChanged({
  signs,
  today,
  className,
}: {
  signs: readonly ReportSign[]
  today: string
  className?: string
}) {
  return (
    <Part title={WHAT_CHANGED} className={className}>
      {signs.length === 0 ? (
        <p className="text-muted-foreground">{NOTHING_CHANGED}</p>
      ) : (
        <ShowFirst
          items={signs}
          label={WHAT_CHANGED}
          keyOf={(sign, index) => `${sign.kind}-${String(index)}`}
          render={(sign) => (
            <div className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]">
              <span className="text-caption text-muted-foreground tabular-nums sm:pt-0.5">
                {whenWords(sign.date ?? '', today)}
              </span>
              <span className="min-w-0 text-pretty text-foreground">{sign.what_happened}</span>
              <span className="min-w-0 text-caption sm:max-w-40 sm:pt-0.5 sm:text-right">
                <SourceName source={{ source: sign.source, url: sign.source_url ?? null }} />
              </span>
            </div>
          )}
        />
      )}
    </Part>
  )
}

// --- The bottom ----------------------------------------------------------------------------------

/** A part that opens on a click (choice 28): closed at first. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="min-w-0 border-t pt-2">
      <h2 className="text-ui font-semibold text-foreground">
        <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-md py-1.5 text-left transition-colors hover:text-muted-foreground touch:min-h-11">
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=closed]:-rotate-90"
          />
          {title}
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent className="flex flex-col gap-4 pt-2 pb-1 text-ui">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The result, the tier line, how sure, each sign's points, and what added or took points. */
function Scored({ body }: { body: CompanyReport }) {
  // Strongest first. Equal points keep the order the research gave.
  const signs = [...(body.signs ?? [])].sort((a, b) => b.points - a.points)
  const boosters = body.boosters ?? []
  const dampeners = (body.dampeners ?? []).filter((item) => item.state === 'found')
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <ResultBadge result={body.result} />
        <TierLine tier={body.tier} score={body.score} confidence={body.why_now?.confidence} />
      </div>
      {body.why_now?.confidence === 'low' ? (
        <p className="flex max-w-prose items-start gap-2">
          <Flag aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-review" />
          <span>
            <span className="font-semibold">{THIN_LEAD}</span> {THIN_LEAD_NEXT}
          </span>
        </p>
      ) : null}
      {signs.length === 0 ? (
        <p className="text-muted-foreground">{NO_SIGN}</p>
      ) : (
        <ul aria-label={SIGNS} className="flex flex-col gap-2">
          {signs.map((sign, index) => (
            <li key={`${sign.kind}-${String(index)}`} className="flex flex-col gap-0.5">
              <span className="text-pretty">{sign.label}</span>
              <Meta>
                <span>{pointsWords(sign.points)}</span>
                {sign.strength ? <span>{STRENGTH_WORDS[sign.strength]}</span> : null}
                {sign.checked ? null : <FromSearchMark />}
              </Meta>
            </li>
          ))}
        </ul>
      )}
      {boosters.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{IN_FAVOUR}</p>
          <ul aria-label={IN_FAVOUR} className="flex flex-col gap-1">
            {boosters.map((booster) => (
              <li key={booster.id} className="text-pretty">
                {booster.label}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {dampeners.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{DAMPENERS}</p>
          <ul aria-label={DAMPENERS} className="flex flex-col gap-2">
            {dampeners.map((dampener) => (
              <li key={dampener.id} className="flex flex-col gap-0.5">
                <span className="text-pretty">{dampener.label}</span>
                {dampener.waived || dampener.strength ? (
                  <span className="text-caption text-muted-foreground">
                    {dampener.waived ??
                      (dampener.strength ? DAMPENER_WORDS[dampener.strength] : null)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  )
}

function FactLine({ fact, today }: { fact: ReportFact; today: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-muted-foreground">{fact.label}</dt>
      <dd className="flex flex-col gap-0.5">
        <span className="text-foreground">{factValueWords(fact, today)}</span>
        <Meta>
          <span>{SOURCE_WORDS[fact.source]}</span>
          {fact.certainty ? <span>{CERTAINTY_WORDS[fact.certainty]}</span> : null}
          {fact.source_date ? <span>{whenWords(fact.source_date, today)}</span> : null}
          {fact.source_url ? <SourceLink href={fact.source_url} /> : null}
        </Meta>
      </dd>
    </div>
  )
}

function FindingLine({ finding, today }: { finding: ReportFinding; today: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="max-w-prose text-pretty">{finding.text}</p>
      <Meta>
        <span>{finding.published ? whenWords(finding.published, today) : DATE_NOT_KNOWN}</span>
        {finding.from_memory ? <span>{FROM_MEMORY}</span> : null}
        <SourceLink href={finding.url} />
      </Meta>
    </div>
  )
}

/** Every fact with its source, then what each source said, with its date and its page. */
function Sources({ body, today }: { body: CompanyReport; today: string }) {
  const facts = body.facts ?? []
  const findings = body.findings ?? []
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="font-semibold">{FACTS}</p>
        {facts.length === 0 ? (
          <p className="text-muted-foreground">{NO_FACT}</p>
        ) : (
          <dl aria-label={FACTS} className="flex flex-col gap-3">
            {facts.map((fact) => (
              <FactLine key={fact.key} fact={fact} today={today} />
            ))}
          </dl>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <p className="font-semibold">{FINDINGS}</p>
        {findings.length === 0 ? (
          <p className="text-muted-foreground">{NO_FINDINGS}</p>
        ) : (
          <>
            <p className="text-caption text-muted-foreground">{FINDINGS_NOTE}</p>
            <ul aria-label={FINDINGS} className="flex flex-col gap-3">
              {findings.map((finding, index) => (
                <li key={`${finding.url}-${String(index)}`}>
                  <FindingLine finding={finding} today={today} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  )
}

function Bottom({ body, today }: { body: CompanyReport; today: string }) {
  const unknown = notKnownYet(body.why_now?.missing)
  return (
    <div className="flex flex-col gap-4">
      {unknown ? (
        <p data-slot="not-known" className="max-w-prose text-ui text-pretty text-muted-foreground">
          <span className="font-semibold text-foreground">{NOT_KNOWN_YET}</span> {unknown}.
        </p>
      ) : null}
      <div className="grid items-start gap-x-6 gap-y-2 lg:grid-cols-2">
        <Fold title={SCORED_TITLE}>
          <Scored body={body} />
        </Fold>
        <Fold title={SOURCES_TITLE}>
          <Sources body={body} today={today} />
        </Fold>
      </div>
    </div>
  )
}

/**
 * From a laptop (Tailwind's `xl`, 1280px) the side panel sits beside the left column, after it;
 * under that, it comes first, right under the answer row (choice 32). The order is the code's, not
 * CSS `order`, so the keyboard and a screen reader follow the screen (WCAG 1.3.2 and 2.4.3).
 */
const WIDE = '(min-width: 1280px)'

export function ReportBody({
  row,
  body,
  now,
}: {
  row: ReportOut
  body: CompanyReport
  now?: Date
}) {
  const today = melbourneDate(now ?? new Date())
  const answer = answerOf(body)
  const wide = useMediaQuery(WIDE)
  const left = (
    <div key="left" className="flex min-w-0 flex-col gap-5 text-ui">
      <WhoTheyAre points={whoTheyAre(body, answer.fromSummary)} />
      <Fitout rows={fitoutRows(body, today)} className="border-t pt-5" />
      <WhatChanged
        signs={whatChanged(body.signs ?? [], today)}
        today={today}
        className="border-t pt-5"
      />
    </div>
  )
  const side = <SidePanel key="side" row={row} body={body} today={today} />
  return (
    <div className="flex flex-col gap-6">
      <AnswerRow row={row} body={body} answer={answer} today={today} now={now} />
      {body.brief === true ? null : (
        <p data-slot="old-report" className="flex items-start gap-2 text-ui text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {RESEARCH_AGAIN_TO_ADD}
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
        {wide ? [left, side] : [side, left]}
      </div>
      <Bottom body={body} today={today} />
    </div>
  )
}
