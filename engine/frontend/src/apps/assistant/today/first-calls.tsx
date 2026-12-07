/**
 * First calls (PLAN-V35 T5-3, choice 34): who to call today, up to three, the best call first.
 * The morning job picks them and saves them, so opening Today never asks AI. With none (the job
 * is off, a weekend, nobody to call), the tile isn't drawn at all (`firstCallsOf`).
 *
 * - **Each call:** its place, the company, where the reasons are from as tags (an icon and
 *   words), why this call matters today, and "Today's first line" as a quote, in the serif voice.
 *   Code's own reasons sit under AI's words when they say more, so AI's words can be checked.
 * - **AI's words are marked the house way:** "Written by AI" on each call AI wrote, and "Written
 *   by AI. Check it before you use it." once at the tile's foot. Calls picked by our own rules
 *   have no mark and no first line, and the tile says why in the server's own line (`note`).
 * - **Late tasks HubSpot didn't give** (PLAN-V35 T5-7): when HubSpot was too slow this morning,
 *   the list has no late tasks, and the tile says so in the server's one line (`tasks_note`), so
 *   nobody takes the list for the whole picture. Words only: nothing here is an error.
 * - **Its buttons are quiet:** Log a call (L), and Prep a call, which opens the company's call
 *   prep (the company's page for someone without the Call prep tick). J, K, Enter, L and V work
 *   on each row, as on the rows of Worth a call.
 */
import { Briefcase, Building2, ListTodo, PhoneCall, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { LOG_A_CALL, TODAYS_FIRST_LINE } from '@/apps/companies/words'
import { AiMadeMark } from '@/components/ai-working'
import { Badge } from '@/components/ui/badge'
import { formatTime } from '@/lib/format'
import { ActButton, KeyButton, RowShell, type RowBase } from './row-shell'
import type { TodayFirstCall, TodayFirstCalls, TodayRow } from './rows'
import { Tile, TileLine } from './tile'
import { FIRST_CALL_KIND_WORDS, FIRST_CALLS, pickedAtWords, WHAT_WE_FOUND } from './words'

type Kind = TodayFirstCall['kinds'][number]

const KIND_ICONS: Readonly<Record<Kind, LucideIcon>> = {
  late_task: ListTodo,
  deal: Briefcase,
  account_pick: PhoneCall,
  new_lead: Building2,
}

/** Code's reasons that the words above them don't already say. */
function moreReasons(call: TodayFirstCall): string[] {
  const said = call.why_now
  return call.reasons.filter((reason) => reason.trim() !== '' && !said.includes(reason.trim()))
}

type CallRow = Extract<TodayRow, { kind: 'first_call' }>

function FirstCallRow({
  row,
  onLog,
  ...base
}: RowBase & { row: CallRow; onLog: (() => void) | null }) {
  const labelId = useId()
  const { call, place } = row
  const context = `: ${call.company.name}`
  const reasons = moreReasons(call)
  const line = call.first_line?.trim() || null
  return (
    <RowShell
      {...base}
      labelledBy={labelId}
      words={
        <div className="flex min-w-0 gap-3">
          <span aria-hidden="true" className="w-4 shrink-0 text-muted-foreground tabular-nums">
            {place}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p id={labelId} className="font-semibold break-words text-foreground">
              <span className="sr-only">{place}. </span>
              {call.company.name}
            </p>
            {call.kinds.length > 0 ? (
              <p className="flex min-w-0 flex-wrap items-center gap-1.5">
                {call.kinds.map((kind) => {
                  const Icon = KIND_ICONS[kind]
                  return (
                    <Badge key={kind} variant="outline" className="font-normal">
                      <Icon aria-hidden="true" />
                      {FIRST_CALL_KIND_WORDS[kind]}
                    </Badge>
                  )
                })}
              </p>
            ) : null}
            <p className="max-w-prose text-pretty text-foreground">{call.why_now}</p>
            {reasons.length > 0 ? (
              <ul
                aria-label={WHAT_WE_FOUND}
                className="flex max-w-prose flex-col gap-0.5 text-caption text-pretty text-muted-foreground"
              >
                {reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            ) : null}
            {line ? (
              <figure className="flex max-w-prose flex-col gap-0.5 pt-1">
                <figcaption className="text-caption text-muted-foreground">
                  {TODAYS_FIRST_LINE}
                </figcaption>
                <blockquote className="font-serif text-body text-pretty text-foreground">
                  “{line}”
                </blockquote>
              </figure>
            ) : null}
            {call.ai_written ? <AiMadeMark brief /> : null}
          </div>
        </div>
      }
      buttons={
        onLog || base.main ? (
          <>
            {onLog ? (
              <KeyButton label={LOG_A_CALL} shortcut="L" context={context} onPress={onLog} />
            ) : null}
            {base.main ? <ActButton act={base.main} context={context} /> : null}
          </>
        ) : null
      }
    />
  )
}

export interface FirstCallsTileProps {
  calls: TodayFirstCalls
  rows: readonly CallRow[]
  rowProps: (row: TodayRow) => RowBase
  /** Log a call with a row's company, or null: calls can't be logged. */
  logOf: (row: TodayRow) => (() => void) | null
  className?: string
}

export function FirstCallsTile({ calls, rows, rowProps, logOf, className }: FirstCallsTileProps) {
  if (rows.length === 0) return null
  const note = calls.note?.trim() || null
  const tasksNote = calls.tasks_note?.trim() || null
  const anyAi = rows.some((row) => row.call.ai_written)
  return (
    <Tile name="first-calls" title={FIRST_CALLS} className={className}>
      {note ? (
        <div data-slot="first-calls-note">
          <TileLine className="pb-3">{note}</TileLine>
        </div>
      ) : null}
      {tasksNote ? (
        <div data-slot="first-calls-tasks-note">
          <TileLine className="pb-3">{tasksNote}</TileLine>
        </div>
      ) : null}
      <ol className="flex flex-col">
        {rows.map((row) => (
          <li key={row.id} className="border-t">
            <FirstCallRow {...rowProps(row)} row={row} onLog={logOf(row)} />
          </li>
        ))}
      </ol>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-3 sm:px-6">
        {anyAi ? <AiMadeMark use /> : null}
        <p className="text-caption text-muted-foreground">
          {pickedAtWords(formatTime(calls.made_at))}
        </p>
      </div>
    </Tile>
  )
}
