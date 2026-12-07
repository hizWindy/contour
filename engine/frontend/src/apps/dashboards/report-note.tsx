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
 * - **On one screen** (`compact`) the lines run on as one paragraph of two lines at most; a longer
 *   note ends with "..." and shows whole on hover and to a screen reader, as the strip's other
 *   notes do. The page that scrolls shows every line.
 * - **No note, no box:** the view draws this only when the report has a note with a line.
 */
import { useId } from 'react'
import { Link } from 'react-router'
import type { ReportNote as Note } from '@/api/hooks/report-helpers'
import type { DashboardRow } from '@/api/types'
import { AiMadeMark } from '@/components/ai-working'
import { NextStepButton } from '@/components/next-step/button'
import { cn } from '@/lib/utils'
import { asOfWords, noteLines, WHAT_CHANGED, type NoteButton } from './note'
import { useOneScreen } from './one-screen'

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
  if (lines.length === 0) return null
  const reason = note.ai_written ? null : note.reason?.trim() || null
  const whole = lines.map((line) => line.text).join(' ')

  const head = (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <h3
        id={titleId}
        className={cn('font-semibold text-foreground', compact ? 'text-caption' : 'text-ui')}
      >
        {note.title.trim() || WHAT_CHANGED}
      </h3>
      {note.ai_written ? <AiMadeMark brief /> : null}
      <p className="text-caption text-muted-foreground">{asOfWords(note.made_at, today)}</p>
      {reason ? (
        <p data-slot="note-reason" className="text-caption text-pretty text-muted-foreground">
          {reason}
        </p>
      ) : null}
    </div>
  )

  const list = (
    <ul
      data-slot="note-lines"
      // One screen: one paragraph, two lines at most, whole on hover and to a screen reader.
      title={compact ? whole : undefined}
      className={cn(
        'text-ui text-pretty text-foreground',
        compact ? 'line-clamp-2' : 'flex max-w-prose flex-col gap-1',
      )}
    >
      {lines.map((line, index) => {
        const report = line.module && reportOf ? reportOf(line.module) : null
        return (
          <li key={index} className={compact ? 'inline' : undefined}>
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
            {compact && index < lines.length - 1 ? ' ' : null}
          </li>
        )
      })}
    </ul>
  )

  const act = button ? (
    <div className="shrink-0">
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
    return (
      <section
        aria-labelledby={titleId}
        data-slot="report-note"
        data-compact=""
        className="flex items-center gap-x-6 border-t px-(--card-spacing) pt-2"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {head}
          {list}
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
      {list}
      {act}
    </section>
  )
}
