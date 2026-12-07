/**
 * What changed (PLAN-V35 T5-4, choice 35): the saved note under a report's answer line. Two or
 * three lines on what moved since last week, why, and one thing to do.
 *
 * - **Read, never asked for.** The note comes with the report (`DashboardOut.note`), written
 *   ahead each Monday and saved. Opening a report asks AI nothing.
 * - **Marked "Written by AI"** when AI wrote the lines (`AiMadeMark`, the short form: nothing is
 *   sent from here). Code's own lines have no mark, and say why in the server's one sentence
 *   (`reason`), like the helper being switched off.
 * - **When it was written** shows beside the title: the note is Monday's, and the answer line
 *   above it is today's.
 * - **One button,** and it is one the page already has: a Do next row's own button, drawn by the
 *   shared step button and clicked through the page's own hook (`note.ts`). It is an outline, so
 *   the page keeps its one Navy button. With no such row for this person, there is no button.
 * - **On the Overview** each line is about one report, so it starts with that report's name, as a
 *   link that opens it.
 * - **On one screen** (`compact`) the lines run on as one paragraph of two lines at most. On a
 *   short screen (`SHORT_SCREEN`, like 1280 by 800) the note is one row: its title, its day, one
 *   line and the button, so the chart and Do next keep their room (PLAN-V35 T5-7). A note that is
 *   cut ends with "..." and has "Read all", which opens every line in a small box over the page: a
 *   click, or Enter or Space from the keyboard, and Esc closes it. A screen reader hears the whole
 *   note either way, and a hover shows it too. The page that scrolls shows every line.
 * - **No note, no box:** the view draws this only when the report has a note with a line.
 */
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import type { ReportNote as Note } from '@/api/hooks/report-helpers'
import type { DashboardRow } from '@/api/types'
import { AiMadeMark } from '@/components/ai-working'
import { NextStepButton } from '@/components/next-step/button'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { asOfWords, noteLines, READ_ALL, WHAT_CHANGED, type NoteButton } from './note'
import { useOneScreen, useShortScreen } from './one-screen'

export interface ReportNoteProps {
  note: Note
  /** The note's button, when the page has it for this person now (`noteButtonOf`). */
  button: NoteButton | null
  /** A click on the button: the page's own row click (`useRowActions().onRow`). */
  onAction: (row: DashboardRow, action: string) => void
  /** On the Overview: the report a line is about, to name it and open it. */
  reportOf?: (module: string) => { title: string; href: string } | null
  /**
   * One screen's strip: the same words in less room. Left out: as the report around it, compact
   * on one screen (`useOneScreen`). The Overview is never fitted, so it passes false.
   */
  compact?: boolean
  /** The day today (`YYYY-MM-DD`), for tests. */
  today?: string
}

/**
 * Whether a box's words are cut ("..."): wider than its one line, or taller than its two. Checked
 * again when the box changes size, like a window made narrower, and when its words or its shape
 * change (`key`).
 */
function useCut(on: boolean, key: string): [RefObject<HTMLUListElement | null>, boolean] {
  const box = useRef<HTMLUListElement>(null)
  const [cut, setCut] = useState(false)
  useEffect(() => {
    const shown = box.current
    if (!on || !shown) return
    const look = () => {
      setCut(
        shown.scrollWidth > shown.clientWidth + 1 || shown.scrollHeight > shown.clientHeight + 1,
      )
    }
    look()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(look)
    observer.observe(shown)
    return () => {
      observer.disconnect()
    }
  }, [on, key])
  return [box, cut]
}

export function ReportNote({
  note,
  button,
  onAction,
  reportOf,
  compact: asked,
  today,
}: ReportNoteProps) {
  const titleId = useId()
  const oneScreen = useOneScreen()
  const compact = asked ?? oneScreen
  const lines = noteLines(note)
  const short = useShortScreen() && compact
  const whole = lines.map((line) => line.text).join(' ')
  const [box, cut] = useCut(compact, `${short ? 'row' : 'lines'}|${whole}`)
  if (lines.length === 0) return null
  const reason = note.ai_written ? null : note.reason?.trim() || null
  const title = note.title.trim() || WHAT_CHANGED

  const heading = (
    <h3
      id={titleId}
      className={cn('shrink-0 font-semibold text-foreground', compact ? 'text-caption' : 'text-ui')}
    >
      {title}
    </h3>
  )
  const mark = note.ai_written ? <AiMadeMark brief /> : null
  const asOf = (
    <p className="shrink-0 text-caption text-muted-foreground">{asOfWords(note.made_at, today)}</p>
  )
  const head = (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      {heading}
      {mark}
      {asOf}
      {reason ? (
        <p data-slot="note-reason" className="text-caption text-pretty text-muted-foreground">
          {reason}
        </p>
      ) : null}
    </div>
  )

  const items = (inline: boolean): ReactNode =>
    lines.map((line, index) => {
      const report = line.module && reportOf ? reportOf(line.module) : null
      return (
        <li key={index} className={inline ? 'inline' : undefined}>
          {report ? (
            <>
              <Link
                to={report.href}
                className="rounded-sm font-semibold text-link underline-offset-4 hover:underline"
              >
                {report.title}
              </Link>
              {': '}
            </>
          ) : null}
          {line.text}
          {inline && index < lines.length - 1 ? ' ' : null}
        </li>
      )
    })

  const act = button ? (
    // On a short screen's row the button is 24px high, as the extra-small buttons are.
    <div
      className={cn(
        'shrink-0',
        short &&
          '[&_[data-action]]:h-6 [&_[data-action]]:rounded-md [&_[data-action]]:px-2 [&_[data-action]]:text-caption',
      )}
    >
      <NextStepButton
        action={button.button}
        context={button.name}
        size={compact ? 'sm' : 'default'}
        onClick={() => {
          onAction(button.row, button.button.key)
        }}
      />
    </div>
  ) : null

  if (compact) {
    // On a short screen the reason has no room on the row: it is in the box, so the box is there.
    const more =
      cut || (short && reason) ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="xs" className="shrink-0">
              {READ_ALL}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            aria-label={title}
            className="w-96 max-w-[calc(100vw-2rem)] gap-2"
          >
            <p className="text-caption text-muted-foreground">
              {asOfWords(note.made_at, today)}
              {reason ? ` ${reason}` : null}
            </p>
            <ul data-slot="note-all" className="flex flex-col gap-1 text-pretty">
              {items(false)}
            </ul>
          </PopoverContent>
        </Popover>
      ) : null
    const words = (
      <ul
        ref={box}
        data-slot="note-lines"
        // Whole to a screen reader, on hover, and one press away ("Read all").
        title={whole}
        className={cn(
          'min-w-0 text-ui text-foreground',
          short ? 'flex-1 truncate' : 'line-clamp-2 text-pretty',
        )}
      >
        {items(true)}
      </ul>
    )
    if (short) {
      return (
        <section
          aria-labelledby={titleId}
          data-slot="report-note"
          data-compact=""
          data-short=""
          // One row, pulled 4px into the card's gaps: the chart under it keeps its height.
          className="-my-1 flex min-h-6 items-center gap-x-3 px-(--card-spacing)"
        >
          {heading}
          {mark}
          {asOf}
          {reason ? (
            <p data-slot="note-reason" className="sr-only">
              {reason}
            </p>
          ) : null}
          {words}
          {more}
          {act}
        </section>
      )
    }
    return (
      <section
        aria-labelledby={titleId}
        data-slot="report-note"
        data-compact=""
        className="flex items-center gap-x-6 border-t px-(--card-spacing) pt-2"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {head}
          <div className="flex min-w-0 items-end gap-x-2">
            {words}
            {more}
          </div>
        </div>
        {act}
      </section>
    )
  }
  return (
    <section
      aria-labelledby={titleId}
      data-slot="report-note"
      className="flex flex-col gap-2 border-t px-6 pt-4"
    >
      {head}
      <ul
        data-slot="note-lines"
        className="flex max-w-prose flex-col gap-1 text-ui text-pretty text-foreground"
      >
        {items(false)}
      </ul>
      {act}
    </section>
  )
}
