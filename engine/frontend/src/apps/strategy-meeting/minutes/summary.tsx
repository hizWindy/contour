/**
 * The Summary (PLAN-V38 choice 27): the meeting's points, which go in every email after each
 * person's own actions.
 *
 * - **Who wrote it:** AI's points carry `AiMadeMark`; once edited, "Edited by you". When AI didn't
 *   write it (off, too slow, failed), the server's words say why, and the points are code's own.
 * - **The shaded row at its top:** "Goes to 7 people", Preview, and "Send the summary", which
 *   sends only the ticked emails (the same 5 second hold as the main button). Once sent: "Sent to 7
 *   people at 10:02 am", with `MailCheck`.
 * - **Edit** opens the summary one point a line, with "Back to the AI's summary" once it was
 *   edited. It goes once the summary was sent: what went is what the page shows.
 * - **A reader** sees the points and who gets them, with no buttons.
 */
import { useId, useState } from 'react'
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
import { ICONS } from '../kit/icons'
import type { Part } from './parts'
import { useEditSummary, type Minutes } from './queries'
import { SummarySend } from './send'
import { useOpener } from './use-opener'
import type { MinutesSend } from './use-send'
import {
  BACK_TO_AI,
  CANCEL,
  cameWords,
  EDIT,
  EDIT_SUMMARY,
  EDIT_SUMMARY_LINE,
  goesToWords,
  NO_POINTS,
  NOBODY_GETS_IT,
  ONE_POINT_A_LINE,
  OWN_ACTIONS_FIRST,
  PREVIEW,
  SAVE_CHANGES,
  SEND_SUMMARY,
  SUMMARY,
  TICK_PEOPLE,
} from './words'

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
  const [editing, setEditing] = useState(false)
  const summary = minutes.summary
  const keys = ticked.map((part) => part.key)
  const left = emails.length > 0
  const people = canSend ? keys.length : minutes.goes_to
  const firstTicked = minutes.outgoing.emails.find((email) => keys.includes(email.key))
  const sent = minutes.summary_sent_at !== null

  return (
    <section
      aria-labelledby={titleId}
      data-slot="minutes-summary"
      className="flex flex-col gap-4 rounded-lg border bg-card p-4 sm:p-6"
    >
      {/* The title and its Edit on one line, and who wrote it under them: the column is narrow. */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <h2 id={titleId} className="text-section font-semibold text-foreground">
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
              {people > 0 ? OWN_ACTIONS_FIRST : TICK_PEOPLE}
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
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-ui text-pretty text-foreground">
        {(summary.lines.length > 0 ? summary.lines : [NO_POINTS]).map((line, index) => (
          <li key={index} className="break-words">
            {line}
          </li>
        ))}
      </ul>
      <p className="text-caption text-pretty text-muted-foreground">
        {cameWords(minutes.came.map((person) => person.name))}
      </p>

      {canSend ? <SummaryEdit minutes={minutes} open={editing} onOpenChange={setEditing} /> : null}
    </section>
  )
}

/** Edit the summary: one point a line, and "Back to the AI's summary" once it was edited. */
function SummaryEdit({
  minutes,
  open,
  onOpenChange,
}: {
  minutes: Minutes
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const giveBack = useOpener(open)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" onCloseAutoFocus={giveBack}>
        <DialogHeader>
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
  const errorId = useId()
  const edit = useEditSummary(minutes.id)
  const [text, setText] = useState(() => minutes.summary.lines.join('\n'))
  const problem = edit.error

  const save = (value: string | null): void => {
    edit.mutate(value, { onSuccess: onDone })
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        save(text)
      }}
    >
      <Label htmlFor={fieldId}>{ONE_POINT_A_LINE}</Label>
      <Textarea
        id={fieldId}
        value={text}
        rows={8}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? errorId : undefined}
        className="max-h-[50vh]"
        onChange={(event) => {
          setText(event.target.value)
        }}
      />
      {problem ? (
        <p id={errorId} className="text-caption text-pretty text-destructive-ink">
          {problem.detail ?? problem.title}
        </p>
      ) : null}
      <DialogFooter className="pt-4 sm:items-center">
        {minutes.summary.can_go_back ? (
          <Button
            type="button"
            variant="ghost"
            className="sm:mr-auto"
            disabled={edit.isPending}
            onClick={() => {
              save(null)
            }}
          >
            {BACK_TO_AI}
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={onDone}>
          {CANCEL}
        </Button>
        <Button
          type="submit"
          disabled={edit.isPending || text.trim() === ''}
          aria-busy={edit.isPending || undefined}
        >
          {SAVE_CHANGES}
        </Button>
      </DialogFooter>
    </form>
  )
}
