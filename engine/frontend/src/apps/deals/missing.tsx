/**
 * "Missing for the {stage} stage" (PLAN-V32 choice 14), in a deal page's left column. It merges
 * PLAN-V29's "What's missing" and "Update HubSpot": one row for each must-have field the deal has
 * empty (`DealOut.missing`), with what the calls found and a button.
 *
 * - **What the calls found** is the review's `missing` line for that field, then its plain source
 *   line: "Decision maker tagged: Tom Hale, CFO, named on the 19 Oct call · Call, 19 Oct". A review
 *   fill for the field shows in its row, with its call. A fill for an empty field that isn't a
 *   must-have gets a row of its own.
 * - **A field the review can fill** gets **Fill in HubSpot**: today's flow (`fills.tsx`), with its
 *   preview, 5-second hold, Undo and empty fields only, and Copy while writing is off. A review
 *   writes HubSpot once, so the dialog holds all of the review's fills, whichever row opened it.
 *   Once sent, each row says what happened.
 * - **Any other field** gets **Open in HubSpot** (the deal's own page there, in a new tab), hidden
 *   for a person with no HubSpot user. The decision maker is one of them: it stays off the fill
 *   list on purpose.
 * - **A review saved before PLAN-V32** has missing lines with no field: they show as plain lines
 *   under the rows, so nothing it said is lost. So does a line for a field the deal has since
 *   filled.
 * - **Before Claude's review,** the rows are the deal's empty fields alone, each with Open in
 *   HubSpot. A Viewer sees the rows, and no button.
 */
import { ArrowUpRight, PenLine } from 'lucide-react'
import { useRef, useState } from 'react'
import type { DealFillLine, DealOut } from '@/api/types'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { Button } from '@/components/ui/button'
import { focusIfThere } from '@/lib/focus'
import { HOLD_MS } from '@/lib/hold'
import { safeHref } from '@/lib/safe-href'
import { FillMark, FillsDialog, FromCall } from './fills'
import { missingRowsOf } from './page-data'
import { plainSourcesOf, sentFills } from './review-data'
import type { ReviewView } from './review-view'
import { SourceAfter, Sourced } from './sources'
import { FILL_IN_HUBSPOT, missingTitle, NEW_TAB, OPEN_IN_HUBSPOT } from './page-words'

function OpenInHubSpot({ href }: { href: string }) {
  return (
    <Button asChild variant="outline" size="sm" className="touch:h-11">
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {OPEN_IN_HUBSPOT}
        <ArrowUpRight aria-hidden="true" />
        <span className="sr-only"> {NEW_TAB}</span>
      </a>
    </Button>
  )
}

export function MissingPart({
  deal,
  view,
  canAct,
  holdMs = HOLD_MS,
}: {
  deal: DealOut
  view: ReviewView
  /** Not a Viewer: the rows' buttons show. */
  canAct: boolean
  holdMs?: number
}) {
  const opens = useOpensHubSpot()
  const [open, setOpen] = useState(false)
  // Each open draws the dialog again, so it previews again and keeps nothing from the last one.
  const [run, setRun] = useState(0)
  // The row's Fill in HubSpot: the focus comes back to it as the dialog closes (WCAG 2.4.3).
  const opener = useRef<HTMLElement | null>(null)
  const { rows, lines } = missingRowsOf(deal, view)
  if (rows.length === 0 && lines.length === 0) return null
  const review = view.ready
  const sent: ReadonlyMap<string, DealFillLine> = review ? sentFills(review, deal.fills) : new Map()
  const hubspot = canAct && opens ? safeHref(deal.deal.hubspot_url) : null
  return (
    <section aria-labelledby="deal-missing" className="flex flex-col gap-2">
      <h2 id="deal-missing" className="text-section font-semibold text-balance">
        {missingTitle(deal.deal.stage)}
      </h2>
      {rows.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {rows.map((row) => {
            const done = sent.get(row.field)
            const id = `deal-missing-${row.field}`
            // Its value when the calls name one and no line says more.
            const text = row.line?.text ?? row.fill?.value ?? null
            const canFill = review !== null && row.fill !== null && done?.state !== 'written'
            return (
              <li
                key={row.field}
                data-field={row.field}
                className="flex flex-col gap-2 px-4 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <div className="flex min-w-0 flex-col gap-0.5 text-ui">
                  <p className="min-w-0">
                    <span id={id}>
                      <span className="font-semibold">{row.label}</span>
                      {text ? `: ${text}` : null}
                    </span>
                    {row.line ? (
                      <SourceAfter sources={plainSourcesOf(row.line.sources, view.sources)} />
                    ) : row.fill ? (
                      <>
                        <span aria-hidden="true" className="text-caption text-muted-foreground">
                          {'\u00a0· '}
                        </span>
                        <FromCall fill={row.fill} className="inline-flex" />
                      </>
                    ) : null}
                  </p>
                  {done ? <FillMark line={done} /> : null}
                </div>
                <div className="flex shrink-0 empty:hidden">
                  {canAct && canFill ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="touch:h-11"
                      aria-describedby={id}
                      onClick={(event) => {
                        opener.current = event.currentTarget
                        setRun((now) => now + 1)
                        setOpen(true)
                      }}
                    >
                      <PenLine aria-hidden="true" />
                      {FILL_IN_HUBSPOT}
                    </Button>
                  ) : !row.fill && hubspot ? (
                    <OpenInHubSpot href={hubspot} />
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}
      {lines.length > 0 ? (
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-ui">
          {lines.map((line, index) => (
            <li key={`${String(index)}-${line.text}`}>
              <Sourced inline text={line.text} ids={line.sources} sources={view.sources} />
            </li>
          ))}
        </ul>
      ) : null}
      {review ? (
        <FillsDialog
          key={run}
          open={open}
          onOpenChange={setOpen}
          dealId={deal.deal.deal_id}
          reviewId={review.id}
          holdMs={holdMs}
          focusBack={() => focusIfThere(opener.current)}
        />
      ) : null}
    </section>
  )
}
