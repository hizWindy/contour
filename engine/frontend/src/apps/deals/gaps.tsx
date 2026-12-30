/**
 * The gaps in HubSpot (PLAN-V40 T3-2, choices 17 and 18): one line under "Do this week", the full
 * width of a deal's page, in place of PLAN-V32's "Missing for the {stage} stage". The server works
 * the gaps out and words them (`DealOut.gaps`); the page draws them.
 *
 * - **The one line** is the server's: "HubSpot needs 4 fixes: amount, next step, overview, close
 *   date.", with **Send to {owner}** and **Show**. With no gap: "HubSpot is up to date.", in quiet
 *   text.
 * - **Show** (a button, so Enter and Space work it too) opens the three groups in place, in the
 *   server's order: **Missing** ("Empty. Needed at this stage."), **Not updated for a while**
 *   ("Last changed 4 Aug, 3 months ago.") and **Doesn't match** (the review's own sentence, with
 *   its plain source line). Each row has one button: **Fill in HubSpot** when the review can fill
 *   it (today's flow, `fills.tsx`: the preview, the 5-second hold with Undo, empty fields only),
 *   else **Open in HubSpot** (the deal's page there, in a new tab), hidden for someone with no
 *   HubSpot user. A Viewer sees the rows, and no button.
 * - **What the calls say** about a missing field (the review's line, or the value it fills it
 *   with) shows under its row, with its source. A review's fill for an empty field this stage
 *   doesn't need isn't a gap: it keeps a row under "Also from the calls", so Fill in HubSpot still
 *   offers it (ours, TBC at the look). A review saved before PLAN-V32 has missing lines with no
 *   field: they show as plain lines after the groups, so nothing it said is lost.
 * - **Send to {owner}** (`task-dialog.tsx`'s `GapsTaskDialog`): one HubSpot task for the deal's
 *   owner with every gap, its check, the 5-second hold with Undo, and one send. Hidden for a
 *   Viewer and for someone with no HubSpot user (the server sends no task for them either), and
 *   with nothing to fix or no owner.
 *
 * Every word from the AI here (a Doesn't match line, what the calls say) is plain text: never
 * HTML, and a web address in it is never a link. A server before PLAN-V40 sends no gaps: the
 * page shows "Missing for the {stage} stage" in its left column, as before (`MissingPart`).
 */
import { ArrowUpRight, ChevronDown, ChevronUp, PenLine, Send } from 'lucide-react'
import { useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { DealFillLine, DealOut, ReviewFill, ReviewMissing, Schemas } from '@/api/types'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { Button } from '@/components/ui/button'
import { focusIfThere } from '@/lib/focus'
import { HOLD_MS } from '@/lib/hold'
import { safeHref } from '@/lib/safe-href'
import { FillMark, FillsDialog, FromCall } from './fills'
import { missingRowsOf, type ActionAccess } from './page-data'
import { plainSourcesOf, sentFills, type SourceMap } from './review-data'
import type { ReviewView } from './review-view'
import { SourceAfter, Sourced } from './sources'
import { GapsTaskDialog } from './task-dialog'
import {
  ALSO_FROM_CALLS,
  FILL_IN_HUBSPOT,
  FROM_THE_CALLS,
  GAP_GROUPS,
  HIDE,
  missingTitle,
  NEW_TAB,
  OPEN_IN_HUBSPOT,
  SHOW,
  sendToWords,
} from './page-words'

type DealGap = Schemas['DealGap']

/** The groups, in the server's order. */
const KINDS = ['missing', 'not_updated', 'doesnt_match'] as const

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

/**
 * "Missing for the {stage} stage" (PLAN-V32 choice 14), for a server before PLAN-V40, which sends
 * no gaps: one row for each must-have field the deal has empty, with what the calls found and a
 * button (Fill in HubSpot or Open in HubSpot), then a fill for an empty field that isn't a
 * must-have, and a review's lines with no row of their own as plain lines.
 */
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

/** A row's button: Fill in HubSpot, which opens the review's fills, described by its row. */
function FillButton({
  describedBy,
  onFill,
}: {
  describedBy: string
  onFill: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="touch:h-11"
      aria-describedby={describedBy}
      onClick={onFill}
    >
      <PenLine aria-hidden="true" />
      {FILL_IN_HUBSPOT}
    </Button>
  )
}

/** What the calls say about a missing field: the review's line, or the value a call gives it. */
function FromTheCalls({
  line,
  fill,
  sources,
}: {
  line: ReviewMissing | null
  fill: ReviewFill | null
  sources: SourceMap
}) {
  const text = line?.text ?? fill?.value ?? null
  if (!text) return null
  return (
    <p className="text-caption text-muted-foreground">
      {FROM_THE_CALLS} <span>{text}</span>
      {line ? (
        <SourceAfter sources={plainSourcesOf(line.sources, sources)} />
      ) : fill ? (
        <>
          <span aria-hidden="true">{'\u00a0· '}</span>
          <FromCall fill={fill} className="inline-flex" />
        </>
      ) : null}
    </p>
  )
}

/** One row: the field, the server's words for it, then its one button. */
function GapRow({
  gap,
  children,
  button,
}: {
  gap: { kind: DealGap['kind'] | 'fill'; field: string; label: string }
  children: ReactNode
  button: ReactNode
}) {
  return (
    <li
      data-gap={gap.kind}
      data-field={gap.field}
      className="grid gap-x-4 gap-y-1 px-4 py-2 text-ui sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] sm:items-start"
    >
      <span id={`deal-gap-${gap.field}-label`} className="font-semibold">
        {gap.label}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">{children}</div>
      <div className="flex shrink-0 empty:hidden sm:justify-end">{button}</div>
    </li>
  )
}

/** A group of rows under its name: "Missing", "Not updated for a while", "Doesn't match". */
function GapGroup({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-ui font-semibold">
        {title}
      </h3>
      <ul className="flex flex-col divide-y rounded-lg border bg-card">{children}</ul>
    </section>
  )
}

export function GapsPart({
  deal,
  view,
  access,
  holdMs = HOLD_MS,
}: {
  deal: DealOut
  view: ReviewView
  access: ActionAccess
  holdMs?: number
}) {
  const opens = useOpensHubSpot()
  const [shown, setShown] = useState(false)
  // Fill in HubSpot: one dialog for the review's fills, drawn again for each open.
  const [filling, setFilling] = useState(false)
  const [fillRun, setFillRun] = useState(0)
  const fillOpener = useRef<HTMLElement | null>(null)
  // Send to {owner}: drawn again for each open, so each check has a new key.
  const [sending, setSending] = useState(false)
  const [sendRun, setSendRun] = useState(0)
  const sendButton = useRef<HTMLButtonElement>(null)
  const gaps = deal.gaps
  if (!gaps) return null

  const review = view.ready
  const body = view.body
  const sent: ReadonlyMap<string, DealFillLine> = review ? sentFills(review, deal.fills) : new Map()
  const hubspot = access.canAct && opens ? safeHref(deal.deal.hubspot_url) : null
  const items = gaps.items
  const named = new Set(items.map((gap) => gap.field))
  const fills = review ? (body?.fills ?? []) : []
  const fillOf = (field: string) => fills.find((fill) => fill.field === field) ?? null
  const lineOf = (field: string) =>
    (body?.missing ?? []).find((line) => line.field === field) ?? null
  // A fill for a field that isn't a gap keeps its row; a line with no field stays as a line.
  const extra = fills.filter((fill) => !named.has(fill.field))
  const oldLines = (body?.missing ?? []).filter((line) => !line.field)
  const more = items.length > 0 || extra.length > 0 || oldLines.length > 0
  const task = access.canTask ? gaps.task : null
  const groupsId = 'deal-gaps-groups'

  const onFill = (event: MouseEvent<HTMLButtonElement>): void => {
    fillOpener.current = event.currentTarget
    setFillRun((now) => now + 1)
    setFilling(true)
  }
  /** Fill in HubSpot while the field is still to fill, else Open in HubSpot, for one row. */
  const buttonOf = (field: string, fill: boolean): ReactNode => {
    if (!access.canAct) return null
    if (fill && review) {
      return sent.get(field)?.state === 'written' ? null : (
        <FillButton describedBy={`deal-gap-${field}-label deal-gap-${field}`} onFill={onFill} />
      )
    }
    return hubspot ? <OpenInHubSpot href={hubspot} /> : null
  }

  return (
    <section
      aria-labelledby="deal-gaps-title"
      data-slot="deal-gaps"
      data-gaps={items.length}
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2
          id="deal-gaps-title"
          className={
            items.length > 0
              ? 'min-w-0 flex-1 basis-72 text-body font-semibold text-balance'
              : 'min-w-0 flex-1 basis-72 text-ui font-normal text-muted-foreground'
          }
        >
          {gaps.sentence}
        </h2>
        {task || more ? (
          <div className="flex flex-wrap gap-2">
            {task ? (
              <Button
                ref={sendButton}
                type="button"
                variant="outline"
                size="sm"
                className="touch:h-11"
                onClick={() => {
                  setSendRun((now) => now + 1)
                  setSending(true)
                }}
              >
                <Send aria-hidden="true" />
                {sendToWords(deal.deal.owner)}
              </Button>
            ) : null}
            {more ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="touch:h-11"
                aria-expanded={shown}
                aria-controls={shown ? groupsId : undefined}
                onClick={() => {
                  setShown((now) => !now)
                }}
              >
                {shown ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                {shown ? HIDE : SHOW}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {shown ? (
        <div id={groupsId} data-slot="deal-gaps-groups" className="flex flex-col gap-4">
          {KINDS.map((kind) => {
            const rows = items.filter((gap) => gap.kind === kind)
            if (rows.length === 0) return null
            return (
              <GapGroup key={kind} id={`deal-gaps-${kind}`} title={GAP_GROUPS[kind]}>
                {rows.map((gap) => (
                  <GapRow key={gap.field} gap={gap} button={buttonOf(gap.field, gap.fill)}>
                    <p className="min-w-0">
                      <span id={`deal-gap-${gap.field}`}>{gap.words}</span>
                      {gap.kind === 'doesnt_match' ? (
                        <SourceAfter sources={plainSourcesOf(gap.sources, view.sources)} />
                      ) : null}
                    </p>
                    {gap.kind === 'missing' ? (
                      <FromTheCalls
                        line={lineOf(gap.field)}
                        fill={fillOf(gap.field)}
                        sources={view.sources}
                      />
                    ) : null}
                    {sent.get(gap.field) ? (
                      <FillMark line={sent.get(gap.field) as DealFillLine} />
                    ) : null}
                  </GapRow>
                ))}
              </GapGroup>
            )
          })}
          {extra.length > 0 ? (
            <GapGroup id="deal-gaps-fills" title={ALSO_FROM_CALLS}>
              {extra.map((fill) => (
                <GapRow
                  key={fill.field}
                  gap={{ kind: 'fill', field: fill.field, label: fill.label }}
                  button={buttonOf(fill.field, true)}
                >
                  <p className="min-w-0">
                    <span id={`deal-gap-${fill.field}`}>{fill.value}</span>
                    <span aria-hidden="true" className="text-caption text-muted-foreground">
                      {'\u00a0· '}
                    </span>
                    <FromCall fill={fill} className="inline-flex" />
                  </p>
                  {sent.get(fill.field) ? (
                    <FillMark line={sent.get(fill.field) as DealFillLine} />
                  ) : null}
                </GapRow>
              ))}
            </GapGroup>
          ) : null}
          {oldLines.length > 0 ? (
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-ui">
              {oldLines.map((line, index) => (
                <li key={`${String(index)}-${line.text}`}>
                  <Sourced inline text={line.text} ids={line.sources} sources={view.sources} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {review ? (
        <FillsDialog
          key={`fill-${String(fillRun)}`}
          open={filling}
          onOpenChange={setFilling}
          dealId={deal.deal.deal_id}
          reviewId={review.id}
          holdMs={holdMs}
          focusBack={() => focusIfThere(fillOpener.current)}
        />
      ) : null}
      {task ? (
        <GapsTaskDialog
          key={`send-${String(sendRun)}`}
          open={sending}
          onOpenChange={setSending}
          dealId={deal.deal.deal_id}
          owner={deal.deal.owner}
          holdMs={holdMs}
          focusBack={() => focusIfThere(sendButton.current)}
        />
      ) : null}
    </section>
  )
}
