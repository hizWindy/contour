/**
 * One week's report on the weekly report's page (PLAN-V35 T5-2, choice 33). Top to bottom:
 *
 * 1. **The week** and where its report stands: a Draft or a Sent badge, with its icon.
 * 2. **Your week in numbers:** code's four numbers, and one plain sentence on where they come
 *    from. AI never writes them, and a failed draft never takes them away. Under three of them,
 *    how they stand against the week before (PLAN-V41 T3-2), when that is fair to say.
 * 3. **AI's work,** in the house way (`AiWorking`): "Writing your weekly report for the week of 7
 *    December", its two steps, and that you can leave. A failed draft says why in the server's
 *    words, with "Draft it again". A report that came back with no AI text says why in one quiet
 *    line, and has no Draft button: the person writes the answers themselves.
 * 4. **Your answers:** the three questions. Each box saves as you go (`use-answer.ts`).
 * 5. **Send my report:** the page's one Navy button. It asks first, because a sent report can't
 *    be changed (DESIGN.md "A real confirmation"). It saves what isn't saved, then sends once: a
 *    second click or Enter does nothing more. Once sent, the report is read-only and says when
 *    it was sent, and the focus is on its title. After "Keep editing", or a send that didn't go,
 *    it is back on the button.
 *
 * **It fills itself in** (PLAN-V41 T3-6, choice 38): with that helper on, AI adds a few lines each
 * weekday, so this week's report is there from Monday on. Under "Your answers", "AI added 2 lines
 * today." A box the person changed or cleared stays as it is, and AI's newer lines wait beside it
 * (`answer-field.tsx`). Three things follow:
 *
 * - **"Draft it now" stays** while the report holds only those daily lines: AI's draft of the whole
 *   week is still to come (on Friday at noon, or when it is pressed).
 * - **Sending before Friday at noon** has its own question: "The week isn't over. Send it now?" It
 *   is one question, never two.
 * - **A line AI added since the page was read** is never sent unseen. A send says when AI had last
 *   written in the report on screen as Send was pressed. If it wrote since, the server refuses and
 *   says why, and the page shows the new line.
 *
 * **Open in two tabs, or on a phone too** (PLAN-V41 T3-9): the boxes take the newer words when this
 * window gets the focus back (`index.tsx`, `use-answer.ts`), and words changed somewhere else are
 * never sent unseen, in the same way as AI's (`editedAtToSend`). If it was sent somewhere else, the
 * page shows it as sent, and words typed here that it doesn't have stay under their answer, to copy
 * (`answer-field.tsx`). The focus goes there from the box that went, and an open question closes.
 *
 * A week with no report yet says so in the serif voice, with its numbers so far, and "Draft it
 * now" where the server would start one. Under it, one line says what the draft will hold: AI's
 * three answers, or with AI drafting switched off (`ai_enabled`), code's numbers only, with the
 * answers the person's to write (PLAN-V35 T5-7). A Viewer reads everything and has no buttons.
 */
import { CircleCheck, Info, PenLine, RefreshCw, Send } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAiWorkFollows } from '@/api/hooks/ai-work'
import {
  useDraftingReport,
  useDraftWeeklyReport,
  useSendWeeklyReport,
  useWeekNumbers,
  type WeekChange,
  type WeeklyAnswerKey,
  type WeeklyReport,
  type WeeklyReports,
  type WeekNumbers,
} from '@/api/hooks/weekly-reports'
import { useCanWrite } from '@/auth/can'
import { AiMadeMark, AiWorking, aiTask } from '@/components/ai-working'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber } from '@/lib/format'
import { toastProblem } from '@/lib/problems'
import { AnswerField, AnswerPending, AnswerText } from './answer-field'
import { forgetReport } from './kept'
import {
  ANSWER_KEYS,
  draftOf,
  editedAtToSend,
  hasAiWords,
  sendBlockOf,
  sentEarly,
  type AskedReport,
  type WeekEntry,
} from './rules'
import { useAnswer, type AnswerBox } from './use-answer'
import {
  addedTodayWords,
  ANSWERS_TITLE,
  BADGE_WORDS,
  changeWords,
  CHECK_BEFORE_SENDING,
  COUNTED_AGAIN,
  countedWords,
  draftNote,
  DRAFT_NOTE_DAILY,
  DRAFT_WORDS,
  KEEP_EDITING,
  LOADING_CHANGE,
  noReportWords,
  NOT_SENT_UNSAVED,
  NUMBER_NAMES,
  NUMBERS_NOTE,
  NUMBERS_TITLE,
  questionOf,
  REPORT_SENT,
  SEND_BLOCKS,
  SEND_DETAIL,
  SEND_EARLY_DETAIL,
  SEND_EARLY_TITLE,
  SEND_MY_REPORT,
  SENDING,
  sendTitle,
  SENT_READ_ONLY,
  sentWords,
  VIEWER_NOTE,
  weekHeading,
  weekOfWords,
} from './words'

const CARD = 'flex flex-col gap-6 rounded-lg border bg-card p-4 sm:p-6'

/** The week's title: it takes the focus when a button that was pressed goes away. */
function WeekTitle({
  entry,
  titleId,
  ref,
}: {
  entry: WeekEntry
  titleId: string
  ref?: React.Ref<HTMLHeadingElement>
}) {
  return (
    <h2
      ref={ref}
      id={titleId}
      tabIndex={-1}
      className="rounded-sm text-section font-semibold text-balance text-foreground"
    >
      {weekHeading(entry.which, entry.start, entry.end)}
    </h2>
  )
}

/**
 * Code's four numbers, each with its name, and where they come from. Under three of them, one line
 * against the week before. While that is on its way, its place is kept, so nothing moves.
 */
function Numbers({
  numbers,
  change,
  comparing,
  note,
}: {
  numbers: WeekNumbers
  /** Null: nothing fair to compare (a Monday, or a first week). */
  change: WeekChange | null
  comparing: boolean
  /** What to say after where they come from: when they were counted, and whether they can move. */
  note?: string
}) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} data-slot="weekly-numbers" className="flex flex-col gap-3">
      <h3 id={titleId} className="text-ui font-semibold text-foreground">
        {NUMBERS_TITLE}
      </h3>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        {NUMBER_NAMES.map(({ key, label }) => (
          <div key={key} className="flex min-w-0 flex-col gap-0.5">
            <dt className="order-2 text-caption text-muted-foreground">{label}</dt>
            <dd className="order-1 text-title font-semibold text-foreground tabular-nums">
              {formatNumber(numbers[key])}
            </dd>
            {key === 'deals_moved' ? null : change ? (
              <dd
                data-slot="weekly-change"
                className="order-3 text-caption text-balance text-foreground"
              >
                {changeWords(change[key], change.until)}
              </dd>
            ) : comparing ? (
              <dd aria-hidden="true" className="order-3 pt-0.5">
                <Skeleton className="h-4 w-4/5" />
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
      {comparing ? (
        <span role="status" className="sr-only">
          {LOADING_CHANGE}
        </span>
      ) : null}
      <p className="max-w-prose text-caption text-pretty text-muted-foreground">
        {note ? `${NUMBERS_NOTE} ${note}` : NUMBERS_NOTE}
      </p>
    </section>
  )
}

/** A report's own numbers, as it has them: counted when it was drafted, sent, or its week ended. */
function ReportNumbers({ report }: { report: WeeklyReport }) {
  const week = useWeekNumbers(report.week_start)
  return (
    <Numbers
      numbers={report.numbers}
      change={week.data?.change ?? null}
      comparing={week.isPending}
      note={[countedWords(report.counted_at), report.status === 'sent' ? null : COUNTED_AGAIN]
        .filter(Boolean)
        .join(' ')}
    />
  )
}

/** A week with no report yet: its numbers so far. It says nothing while they can't be read. */
function NumbersSoFar({ weekStart }: { weekStart: string }) {
  const week = useWeekNumbers(weekStart)
  if (!week.data) return null
  return (
    <div className="border-t pt-6">
      <Numbers numbers={week.data.numbers} change={week.data.change} comparing={false} />
    </div>
  )
}

/** A week with no report yet: the serif voice, and "Draft it now" where a draft would start. */
export function NoReport({
  entry,
  data,
  onStarted,
}: {
  entry: WeekEntry
  data: WeeklyReports
  /** A draft started here: the report takes the focus as it comes. */
  onStarted: (weekStart: string) => void
}) {
  const titleId = useId()
  const noteId = useId()
  const canWrite = useCanWrite('companies.call_logs')
  const draft = useDraftWeeklyReport()
  const kind = draftOf(entry, data, canWrite)
  return (
    <section aria-labelledby={titleId} data-slot="weekly-report" data-state="none" className={CARD}>
      <WeekTitle entry={entry} titleId={titleId} />
      <p className="font-serif text-section text-foreground">{noReportWords(entry.which)}</p>
      {kind ? (
        <div className="flex flex-col items-start gap-2">
          <Button
            type="button"
            className="touch:h-11"
            disabled={draft.isPending}
            aria-describedby={noteId}
            onClick={() => {
              if (draft.isPending) return
              draft.mutate(
                { weekStart: entry.start },
                {
                  onSuccess: () => {
                    onStarted(entry.start)
                  },
                  onError: toastProblem,
                },
              )
            }}
          >
            <PenLine aria-hidden="true" />
            {DRAFT_WORDS[kind]}
          </Button>
          <p id={noteId} className="max-w-prose text-caption text-pretty text-muted-foreground">
            {draftNote(data.ai_enabled)}
          </p>
        </div>
      ) : null}
      {data.gets_report ? <NumbersSoFar weekStart={entry.start} /> : null}
    </section>
  )
}

/** The three boxes, by their keys. */
type Boxes = Readonly<Record<WeeklyAnswerKey, AnswerBox>>

export interface ReportProps {
  entry: WeekEntry & { report: WeeklyReport }
  data: WeeklyReports
  /** A button pressed on the page started this report: its title takes the focus. */
  focusTitle?: boolean
}

export function Report({ entry, data, focusTitle = false }: ReportProps) {
  const { report } = entry
  const titleId = useId()
  const answersId = useId()
  const draftNoteId = useId()
  const blockId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const canWrite = useCanWrite('companies.call_logs')
  const drafting = report.status === 'drafting'
  const sent = report.status === 'sent'
  const editable = canWrite && report.can_edit && !drafting && !sent
  const labels = Object.fromEntries(
    report.answers.map((answer) => [answer.key, questionOf(answer)]),
  ) as Partial<Record<WeeklyAnswerKey, string>>
  const boxes: Boxes = {
    wins: useAnswer(report, 'wins', labels.wins ?? '', editable),
    help: useAnswer(report, 'help', labels.help ?? '', editable),
    focus: useAnswer(report, 'focus', labels.focus ?? '', editable),
  }
  const texts: Record<WeeklyAnswerKey, string> = {
    wins: boxes.wins.text,
    help: boxes.help.text,
    focus: boxes.focus.text,
  }

  // While AI drafts, the report is read every 2 seconds, and each answer moves the steps on.
  useDraftingReport(report)
  const followed = useAiWorkFollows('weekly_report', report.id)
  const draft = useDraftWeeklyReport()
  const send = useSendWeeklyReport()
  const [confirming, setConfirming] = useState(false)
  // As Send was pressed: whether the week was still on, when AI had last written in the report on
  // screen, and its words with when they last changed. A save may bring a newer line back behind
  // the question, or words from another tab, and nobody has seen those.
  const [asked, setAsked] = useState<AskedReport & { early: boolean; aiAt: string | null }>({
    early: false,
    aiAt: null,
    editedAt: null,
    answers: [],
  })
  const [sending, setSending] = useState(false)
  // One question sends once. The first press takes it, so a second click or Enter starts nothing,
  // also while the question closes.
  const maySend = useRef(false)
  const [sendProblem, setSendProblem] = useState<string | null>(null)
  const sendButton = useRef<HTMLButtonElement>(null)
  const answersPart = useRef<HTMLElement>(null)

  useEffect(() => {
    if (focusTitle) title.current?.focus({ preventScroll: true })
    // Once, as the report first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** What had the focus is gone. It goes to Send, to words that aren't in the report, or the title. */
  const focusOn = useCallback((): void => {
    const left = answersPart.current?.querySelector<HTMLElement>(
      '[data-slot="weekly-left"] textarea',
    )
    if (left && !sendButton.current) left.focus()
    else (sendButton.current ?? title.current)?.focus({ preventScroll: true })
  }, [])

  // Sent from another tab or a phone with the cursor in a box here: the box is gone. This page's
  // own Send has no box in use, and its question gives the focus back as it closes.
  const inUse = ANSWER_KEYS.some((key) => boxes[key].inUse)
  const wasSent = useRef(sent)
  useEffect(() => {
    if (sent && !wasSent.current && inUse) focusOn()
    wasSent.current = sent
  }, [sent, inUse, focusOn])

  // Sent, or being drafted, somewhere else: there is nothing to ask any more.
  if (confirming && !editable && !sending) setConfirming(false)

  /** Every box saved: true when the server has every word. */
  const flushAll = async (): Promise<boolean> => {
    const saved = await Promise.all([boxes.wins.flush(), boxes.help.flush(), boxes.focus.flush()])
    return saved.every(Boolean)
  }

  const startDraft = (): void => {
    if (draft.isPending) return
    // The button goes while AI writes: the focus stays on the report.
    title.current?.focus({ preventScroll: true })
    // What the person typed goes first: AI never writes in a box they changed.
    void flushAll().then(() => {
      draft.mutate({ weekStart: report.week_start }, { onError: toastProblem })
    })
  }

  const sendNow = (): void => {
    if (!maySend.current) return
    maySend.current = false
    setSending(true)
    setSendProblem(null)
    const stop = (): void => {
      setSending(false)
      setConfirming(false)
    }
    void flushAll().then((saved) => {
      if (!saved) {
        setSendProblem(NOT_SENT_UNSAVED)
        stop()
        return
      }
      const editedAt = editedAtToSend(asked, {
        wins: boxes.wins.lastSave(),
        help: boxes.help.lastSave(),
        focus: boxes.focus.lastSave(),
      })
      send.mutate(
        { reportId: report.id, aiAt: asked.aiAt, editedAt },
        {
          onSuccess: () => {
            forgetReport(report.id)
            toast(REPORT_SENT)
            stop()
          },
          onError: (problem) => {
            toastProblem(problem)
            stop()
          },
        },
      )
    })
  }

  const draftKind = draftOf(entry, data, canWrite)
  const block = editable ? sendBlockOf(texts) : null
  const task = aiTask('weekly_report', weekOfWords(report.week_start))
  // A note with no failure behind it: why AI's draft isn't here (switched off, a limit, nothing
  // to read). AI's daily lines may be. A failed draft says its own reason in AI's piece.
  const quietNote = report.status === 'ready' ? report.note?.trim() : null
  const added = drafting ? null : addedTodayWords(report.added_today)

  return (
    <section
      aria-labelledby={titleId}
      data-slot="weekly-report"
      data-state={report.status}
      className={CARD}
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <WeekTitle ref={title} entry={entry} titleId={titleId} />
          {drafting ? null : sent ? (
            <Badge variant="pass">
              <CircleCheck aria-hidden="true" />
              {BADGE_WORDS.sent}
            </Badge>
          ) : (
            <Badge variant="outline">
              <PenLine aria-hidden="true" />
              {BADGE_WORDS.draft}
            </Badge>
          )}
        </div>
        {sent ? (
          <p data-slot="weekly-sent" className="text-ui text-pretty text-muted-foreground">
            {sentWords(report.sent_at)} {SENT_READ_ONLY}
          </p>
        ) : null}
      </div>

      <ReportNumbers report={report} />

      {drafting || report.status === 'failed' ? (
        <div className="flex flex-col gap-3 border-t pt-6">
          <AiWorking
            {...task}
            state={drafting ? 'working' : 'failed'}
            stage={report.stage}
            canLeave={followed}
            reason={report.note}
            retry={
              draftKind === 'again' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="touch:h-11"
                  disabled={draft.isPending}
                  onClick={startDraft}
                >
                  <RefreshCw aria-hidden="true" />
                  {DRAFT_WORDS.again}
                </Button>
              ) : undefined
            }
          />
          {drafting ? (
            <p className="pl-7 text-caption text-pretty text-muted-foreground">
              {CHECK_BEFORE_SENDING}
            </p>
          ) : null}
        </div>
      ) : null}

      <section
        ref={answersPart}
        aria-labelledby={answersId}
        className="flex flex-col gap-4 border-t pt-6"
      >
        <div className="flex flex-col gap-1">
          <h3 id={answersId} className="text-ui font-semibold text-foreground">
            {ANSWERS_TITLE}
          </h3>
          {added ? (
            <p data-slot="weekly-added" className="text-ui text-muted-foreground">
              {added}
            </p>
          ) : null}
        </div>
        {draftKind === 'first' ? (
          // Only AI's daily lines so far. Quiet: Send is the page's one Navy button.
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              disabled={draft.isPending}
              aria-describedby={draftNoteId}
              onClick={startDraft}
            >
              <PenLine aria-hidden="true" />
              {DRAFT_WORDS.first}
            </Button>
            <p id={draftNoteId} className="text-caption text-pretty text-muted-foreground">
              {report.ai_written ? DRAFT_NOTE_DAILY : draftNote(data.ai_enabled)}
            </p>
          </div>
        ) : null}
        {quietNote ? (
          <p
            data-slot="weekly-note"
            className="flex max-w-prose items-start gap-2 text-ui text-pretty text-muted-foreground"
          >
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {quietNote}
          </p>
        ) : null}
        <div className="flex flex-col gap-6">
          {report.answers.map((answer) =>
            // Grey only where AI may write: words that are there stay in view, and a box the person
            // cleared stays empty.
            drafting && answer.text.trim() === '' && answer.ai_lines.length === 0 ? (
              <AnswerPending key={answer.key} answer={answer} />
            ) : editable ? (
              <AnswerField key={answer.key} answer={answer} box={boxes[answer.key]} />
            ) : (
              <AnswerText
                key={answer.key}
                answer={answer}
                left={boxes[answer.key].left}
                sentAt={report.sent_at}
              />
            ),
          )}
        </div>
      </section>

      {editable ? (
        <div
          data-slot="weekly-send"
          className="flex flex-col gap-3 border-t pt-6 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 flex-col gap-1.5">
            {hasAiWords(report.answers, texts) ? <AiMadeMark /> : null}
            {block ? (
              <p id={blockId} className="text-caption text-muted-foreground">
                {SEND_BLOCKS[block]}
              </p>
            ) : null}
            {sendProblem ? (
              <p role="alert" className="text-caption text-destructive-ink">
                {sendProblem}
              </p>
            ) : null}
          </div>
          <Button
            ref={sendButton}
            type="button"
            className="shrink-0 touch:h-11"
            disabled={block !== null || sending}
            aria-describedby={block ? blockId : undefined}
            onClick={() => {
              setSendProblem(null)
              setAsked({
                early: sentEarly(report),
                aiAt: report.ai_at ?? null,
                editedAt: report.edited_at,
                answers: report.answers,
              })
              maySend.current = true
              setConfirming(true)
            }}
          >
            <Send aria-hidden="true" />
            {SEND_MY_REPORT}
          </Button>
        </div>
      ) : !canWrite && !sent && !drafting ? (
        <p className="border-t pt-6 text-ui text-muted-foreground">{VIEWER_NOTE}</p>
      ) : null}

      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          // While it sends, the box stays: its answer closes it.
          if (!sending) setConfirming(open)
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            // Back to Send. It goes once the report is sent: the title then takes the focus.
            focusOn()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {asked.early ? SEND_EARLY_TITLE : sendTitle(report.week_start, report.week_end)}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {asked.early ? `${SEND_EARLY_DETAIL} ${SEND_DETAIL}` : SEND_DETAIL}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sending}>{KEEP_EDITING}</AlertDialogCancel>
            {/* A busy button keeps the focus: marked off, never `disabled`. */}
            <Button
              type="button"
              className="aria-disabled:opacity-50"
              aria-disabled={sending || undefined}
              onClick={sendNow}
            >
              <Send aria-hidden="true" />
              {sending ? SENDING : SEND_MY_REPORT}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
