/**
 * The Summary (PLAN-V38 choice 27): the meeting's points, which go in every email after each
 * person's own actions.
 *
 * - **Who wrote it:** AI's points carry `AiMadeMark`; once edited, "Edited by you". When AI didn't
 *   write it (off, too slow, failed), the server's words say why, and the points are code's own.
 * - **The shaded row at its top:** "Goes to 7 people", Preview, and "Send the summary", which
 *   sends only the ticked emails (the same 5 second hold as the main button). Once sent: "Sent to 7
 *   people at 10:02 am", with `MailCheck`. With nobody ticked, "Nobody will get it" and the ticks
 *   that fix it; with nobody who can get it, why: no Contour address, or nobody to email.
 * - **The points added from the transcript** (`summary.added`, by Add to the minutes) follow the
 *   summary's own, under their own heading. Edit's box holds only the summary's own points: the
 *   finding's Undo, under AI recommends, is the one way to take an added point off.
 * - **Edit** opens the summary one point a line, with "Back to the AI's summary" once it was
 *   edited. It goes once the summary was sent: what went is what the page shows. A save that comes
 *   too late (emailed meanwhile, 409 `minutes_summary_sent`) says so in the server's words, the
 *   minutes are read again (`queries.ts`), and the box keeps the words typed, with only Cancel,
 *   which takes the focus Save had.
 * - **A reader** sees the points and who gets them, with no buttons.
 */
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { ICONS } from '../kit/icons'
import type { Part } from './parts'
import { useEditSummary, type Minutes } from './queries'
import { SummarySend } from './send'
import { useOpener } from './use-opener'
import type { MinutesSend } from './use-send'
import {
  ADDED_FROM_TRANSCRIPT,
  ADDED_STAY,
  BACK_TO_AI,
  CANCEL,
  cameWords,
  EDIT,
  EDIT_SUMMARY,
  EDIT_SUMMARY_LINE,
  goesToWords,
  NO_POINTS,
  NO_CONTOUR_ADDRESS,
  NOBODY_GETS_IT,
  NOBODY_TO_EMAIL,
  ONE_POINT_A_LINE,
  OWN_ACTIONS_FIRST,
  PREVIEW,
  SAVE_CHANGES,
  SEND_SUMMARY,
  SUMMARY,
  SUMMARY_FIXED,
  TICK_PEOPLE,
} from './words'

type Summary = Minutes['summary']

/**
 * A busy button keeps the focus (DESIGN.md "A busy button keeps the focus"): dimmed and marked
 * off with `aria-disabled` while the save is on its way, never `disabled`.
 */
const WAITS = 'aria-disabled:opacity-50'

/** The summary's own points: its lines without the ones added from the transcript. */
function ownPoints(summary: Summary): string[] {
  const added = new Set(summary.added)
  return summary.lines.filter((line) => !added.has(line))
}

/** A list of points, one a line, as the card shows them. */
function Points({ points }: { points: readonly string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-ui text-pretty text-foreground">
      {points.map((point, index) => (
        <li key={index} className="break-words">
          {point}
        </li>
      ))}
    </ul>
  )
}

export interface SummaryCardProps {
  minutes: Minutes
  /** The emails that can still go, and which of them are ticked. */
  emails: readonly Part[]
  ticked: readonly Part[]
  ctl: MinutesSend
  canSend: boolean
  onPreview: (person: string) => void
}

export function SummaryCard({
  minutes,
  emails,
  ticked,
  ctl,
  canSend,
  onPreview,
}: SummaryCardProps) {
  const titleId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const [editing, setEditing] = useState(false)
  const summary = minutes.summary
  const own = ownPoints(summary)
  const keys = ticked.map((part) => part.key)
  const left = emails.length > 0
  const people = canSend ? keys.length : minutes.goes_to
  const firstTicked = minutes.outgoing.emails.find((email) => keys.includes(email.key))
  const sent = minutes.summary_sent_at !== null
  // Why nobody gets it: the ticks this person can change, or else why nobody can get it, so it
  // never points at ticks that aren't there ("0 of 0 people").
  const nobodyWhy =
    canSend && left
      ? TICK_PEOPLE
      : minutes.outgoing.emails.some((email) => email.problem !== null)
        ? NO_CONTOUR_ADDRESS
        : NOBODY_TO_EMAIL

  return (
    <section
      aria-labelledby={titleId}
      data-slot="minutes-summary"
      className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:p-6"
    >
      {/* The title and its Edit on one line, and who wrote it under them: the column is narrow. */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          {/* Edit's dialog gives the focus back here when Edit is gone (the summary went out). */}
          <h2
            id={titleId}
            ref={title}
            tabIndex={-1}
            className="text-section font-semibold text-foreground"
          >
            {SUMMARY}
          </h2>
          {canSend && !sent ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-my-1 ml-auto"
              disabled={ctl.busy}
              onClick={() => {
                setEditing(true)
              }}
            >
              <ICONS.edit aria-hidden="true" />
              {EDIT}
            </Button>
          ) : null}
        </div>
        {/* "Check it before you send it" only while this person can still send it. */}
        {summary.by === 'code' ? null : (
          <AiMadeMark edited={summary.by === 'you'} brief={sent || !canSend} />
        )}
      </div>

      <div
        data-slot="summary-goes-to"
        className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg bg-muted px-3 py-3"
      >
        {minutes.sent_words ? (
          <p className="flex min-w-0 flex-[1_1_12rem] items-center gap-2 text-ui font-semibold text-pass-ink">
            <ICONS.summarySent aria-hidden="true" className="size-4 shrink-0" />
            {minutes.sent_words}
          </p>
        ) : null}
        {!minutes.sent_words || (canSend && left) ? (
          <div className="flex min-w-0 flex-[1_1_12rem] flex-col gap-0.5">
            <p className="text-ui font-semibold text-foreground">
              {people > 0 ? goesToWords(people) : NOBODY_GETS_IT}
            </p>
            <p className="text-caption text-pretty text-muted-foreground">
              {people > 0 ? OWN_ACTIONS_FIRST : nobodyWhy}
            </p>
          </div>
        ) : null}
        {canSend && left ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={!firstTicked}
              onClick={() => {
                if (firstTicked) onPreview(firstTicked.person.id)
              }}
            >
              <ICONS.preview aria-hidden="true" />
              {PREVIEW}
            </Button>
            <SummarySend ctl={ctl} keys={keys} label={SEND_SUMMARY} />
          </div>
        ) : null}
      </div>

      {summary.by === 'code' && summary.note ? (
        <p className="text-caption text-pretty text-muted-foreground">{summary.note}</p>
      ) : null}
      {own.length > 0 || summary.added.length === 0 ? (
        <Points points={own.length > 0 ? own : [NO_POINTS]} />
      ) : null}
      {summary.added.length > 0 ? (
        <div data-slot="summary-added" className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-body font-semibold text-balance text-foreground">
              {ADDED_FROM_TRANSCRIPT}
            </h3>
            {/* AI wrote each one. The mark at the top says so already when AI wrote the rest. */}
            {summary.by === 'ai' ? null : <AiMadeMark brief />}
          </div>
          <Points points={summary.added} />
        </div>
      ) : null}
      <p className="text-caption text-pretty text-muted-foreground">
        {cameWords(minutes.came.map((person) => person.name))}
      </p>

      {canSend ? (
        <SummaryEdit minutes={minutes} open={editing} onOpenChange={setEditing} fallback={title} />
      ) : null}
    </section>
  )
}

/** Edit the summary: one point a line, and "Back to the AI's summary" once it was edited. */
function SummaryEdit({
  minutes,
  open,
  onOpenChange,
  fallback,
}: {
  minutes: Minutes
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where the focus goes when it closes, once Edit is gone. */
  fallback: RefObject<HTMLElement | null>
}) {
  const giveBack = useOpener(open, fallback)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" onCloseAutoFocus={giveBack}>
        {/* Room for the close button, so the line above the title never runs under it. */}
        <DialogHeader className="pr-8">
          <DialogDescription>{EDIT_SUMMARY_LINE}</DialogDescription>
          <DialogTitle className="text-balance">{EDIT_SUMMARY}</DialogTitle>
        </DialogHeader>
        {/* Drawn only while open, so each opening starts from the summary as it is. */}
        <SummaryForm
          minutes={minutes}
          onDone={() => {
            onOpenChange(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function SummaryForm({ minutes, onDone }: { minutes: Minutes; onDone: () => void }) {
  const fieldId = useId()
  const noteId = useId()
  const errorId = useId()
  const edit = useEditSummary(minutes.id)
  // Only the summary's own points: the ones added from the transcript stay apart.
  const [text, setText] = useState(() => ownPoints(minutes.summary).join('\n'))
  const problem = edit.error
  // Emailed while this was open: nothing here can change it now (the server refuses with a 409).
  const sent = minutes.summary_sent_at !== null
  const said = problem ? (problem.detail ?? problem.title) : sent ? SUMMARY_FIXED : null
  const added = minutes.summary.added.length > 0 && !sent
  const described = [added ? noteId : null, said ? errorId : null].filter(Boolean).join(' ')
  const cancel = useRef<HTMLButtonElement>(null)
  /** A save is on its way: a second press, or Back to the AI's, sends nothing. */
  const going = useRef(false)

  // Emailed meanwhile: Save goes, and the focus it had goes to Cancel, not off the dialog.
  useEffect(() => {
    if (!sent) return
    const now = document.activeElement
    if (now === null || now === document.body || now.getAttribute('role') === 'dialog') {
      cancel.current?.focus()
    }
  }, [sent])

  const save = (value: string | null): void => {
    if (going.current) return
    going.current = true
    edit.mutate(value, {
      onSuccess: onDone,
      onSettled: () => {
        going.current = false
      },
    })
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!sent) save(text)
      }}
    >
      <Label htmlFor={fieldId}>{ONE_POINT_A_LINE}</Label>
      <Textarea
        id={fieldId}
        value={text}
        rows={8}
        aria-invalid={problem?.status === 422 ? true : undefined}
        aria-describedby={described || undefined}
        className="max-h-[50vh]"
        onChange={(event) => {
          setText(event.target.value)
        }}
      />
      {added ? (
        <p id={noteId} className="text-caption text-pretty text-muted-foreground">
          {ADDED_STAY}
        </p>
      ) : null}
      {said ? (
        <p id={errorId} role="alert" className="text-caption text-pretty text-destructive-ink">
          {said}
        </p>
      ) : null}
      <DialogFooter className="pt-4 sm:items-center">
        {minutes.summary.can_go_back ? (
          <Button
            type="button"
            variant="ghost"
            aria-disabled={edit.isPending || undefined}
            className={cn('sm:mr-auto', WAITS)}
            onClick={() => {
              save(null)
            }}
          >
            {BACK_TO_AI}
          </Button>
        ) : null}
        <Button ref={cancel} type="button" variant="outline" onClick={onDone}>
          {CANCEL}
        </Button>
        {sent ? null : (
          // A busy Save keeps the focus; with no words it is off, as the box has the focus then.
          <Button
            type="submit"
            disabled={text.trim() === ''}
            aria-disabled={edit.isPending || undefined}
            aria-busy={edit.isPending || undefined}
            className={WAITS}
          >
            {SAVE_CHANGES}
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}
