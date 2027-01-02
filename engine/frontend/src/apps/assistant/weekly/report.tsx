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
 *    it was sent.
 *
 * A week with no report yet says so in the serif voice, with its numbers so far, and "Draft it
 * now" where the server would start one. Under it, one line says what the draft will hold: AI's three answers, or with
 * AI drafting switched off (`ai_enabled`), code's numbers only, with the answers the person's to
 * write (PLAN-V35 T5-7). A Viewer reads everything and has no buttons.
 */
import { CircleCheck, Info, PenLine, RefreshCw, Send } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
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
import { draftOf, hasAiWords, sendBlockOf, type WeekEntry } from './rules'
import { useAnswer, type AnswerBox } from './use-answer'
import {
  ANSWERS_TITLE,
  BADGE_WORDS,
  changeWords,
  CHECK_BEFORE_SENDING,
  COUNTED_AGAIN,
  countedWords,
  draftNote,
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
  // From the first press of Send until its answer: a second click or Enter starts nothing.
  const [sending, setSending] = useState(false)
  const sendingNow = useRef(false)
  const [sendProblem, setSendProblem] = useState<string | null>(null)
  // The Send button goes once the report is sent: the title takes the focus the dialog gives back.
  const focusTitleNext = useRef(false)

  useEffect(() => {
    if (focusTitle) title.current?.focus({ preventScroll: true })
    // Once, as the report first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Every box saved: true when the server has every word. */
  const flushAll = async (): Promise<boolean> => {
    const saved = await Promise.all([boxes.wins.flush(), boxes.help.flush(), boxes.focus.flush()])
    return saved.every(Boolean)
  }

  const draftAgain = (): void => {
    if (draft.isPending) return
    // The button goes while AI writes: the focus stays on the report.
    title.current?.focus({ preventScroll: true })
    // What the person typed goes first: AI only fills the answers left empty.
    void flushAll().then(() => {
      draft.mutate({ weekStart: report.week_start }, { onError: toastProblem })
    })
  }

  const sendNow = (): void => {
    if (sendingNow.current) return
    sendingNow.current = true
    setSending(true)
    setSendProblem(null)
    const stop = (): void => {
      sendingNow.current = false
      setSending(false)
      setConfirming(false)
    }
    void flushAll().then((saved) => {
      if (!saved) {
        setSendProblem(NOT_SENT_UNSAVED)
        stop()
        return
      }
      send.mutate(
        { reportId: report.id },
        {
          onSuccess: () => {
            forgetReport(report.id)
            focusTitleNext.current = true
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
  // A note with no failure behind it: why there is no AI text (switched off, a limit, nothing
  // to read). A failed draft says its own reason in AI's piece.
  const quietNote = report.status === 'ready' && !report.ai_written ? report.note?.trim() : null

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
                  onClick={draftAgain}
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

      <section aria-labelledby={answersId} className="flex flex-col gap-4 border-t pt-6">
        <h3 id={answersId} className="text-ui font-semibold text-foreground">
          {ANSWERS_TITLE}
        </h3>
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
            drafting ? (
              <AnswerPending key={answer.key} answer={answer} />
            ) : editable ? (
              <AnswerField key={answer.key} answer={answer} box={boxes[answer.key]} />
            ) : (
              <AnswerText key={answer.key} answer={answer} />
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
            type="button"
            className="shrink-0 touch:h-11"
            disabled={block !== null || sending}
            aria-describedby={block ? blockId : undefined}
            onClick={() => {
              setSendProblem(null)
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
            if (!focusTitleNext.current) return
            focusTitleNext.current = false
            event.preventDefault()
            title.current?.focus({ preventScroll: true })
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{sendTitle(report.week_start, report.week_end)}</AlertDialogTitle>
            <AlertDialogDescription>{SEND_DETAIL}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sending}>{KEEP_EDITING}</AlertDialogCancel>
            <Button type="button" disabled={sending} onClick={sendNow}>
              <Send aria-hidden="true" />
              {sending ? SENDING : SEND_MY_REPORT}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
