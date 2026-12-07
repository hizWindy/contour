/**
 * Ask your numbers on Reporting (PLAN-V35 T5-5, choice 36): a button in the title's row that opens
 * a side panel. A person picks one of the fixed questions, or types one. Code counts the answer
 * with that person's ticks, the same way as its report; AI only picks which question a typed one
 * means, and never reads the database.
 *
 * - **It keeps a report on one screen.** The button is all it adds to the page; the box, the list
 *   and the answer are in the panel (from the right, or from the bottom on a phone).
 * - **Switched off, there is no button.** The list of questions is a free read (`GET
 *   /dashboards/ask`) made once with the page; until it says the helper is on, nothing shows, so
 *   nobody opens a panel that can only say no.
 * - **A picked question** is asked by its key: no AI, and it works even when AI has had too many
 *   questions. **A typed one** may ask AI, so the shared "AI is working" piece shows while it is
 *   read, with the verb Reading.
 * - **Whose numbers and when.** "Whole team" or "Just me" (greyed out with the reason without a
 *   HubSpot user), and "Now" or "A week ago". Left at "Whole team" and "Now", a typed question's
 *   own words decide ("my calls last week"), and the controls then follow the answer. Changing
 *   one asks the last question again by its key.
 * - **A Viewer picks, and can't type** (PLAN-V35 T5-7, **TBC**): the server says so (`can_type`
 *   is false), and the panel then has no text box and no Ask button, only the list. The server
 *   refuses a typed question from a Viewer too.
 * - **Every status is said in the server's words:** not on the list (with the list under it), no
 *   access, switched off, too many at once, or it failed. A lost connection is the error box.
 * - **Keyboard:** the panel opens on the box; Enter asks; the focus stays where it was after an
 *   answer; the answer is said once, politely, to a screen reader.
 */
import { MessageCircleQuestion } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  askBody,
  useAskNumbers,
  useNumbersList,
  type NumbersAnswer,
  type NumbersAsk,
  type NumbersList,
  type NumbersQuestion,
  type NumbersScope,
  type NumbersWhen,
} from '@/api/hooks/report-helpers'
import { AiWorking } from '@/components/ai-working'
import { NumbersAnswerView } from '@/components/ask-numbers/answer'
import { QuestionList } from '@/components/ask-numbers/questions'
import {
  ANSWER,
  AI_SUBJECT,
  AS_OF,
  ASK,
  ASK_FAILED,
  ASK_HOW,
  ASK_YOUR_NUMBERS,
  COUNTING,
  NO_QUESTIONS,
  NO_QUESTIONS_NEXT,
  PICK_HOW,
  QUESTION_HINT,
  WHEN_WORDS,
  YOUR_QUESTION,
} from '@/components/ask-numbers/words'
import { dashboardWords, ScopeSwitch } from '@/components/dashboards'
import { ErrorState } from '@/components/error-state'
import { Segmented, type SegmentedOption } from '@/components/motion/segmented'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'

const WHEN_OPTIONS: SegmentedOption<NumbersWhen>[] = [
  { value: 'now', label: WHEN_WORDS.now },
  { value: 'week_ago', label: WHEN_WORDS.week_ago },
]

interface AskBodyProps {
  list: NumbersList
  /** The link to a report was followed: the panel closes. */
  onClose: () => void
}

function AskBody({ list, onClose }: AskBodyProps) {
  const ask = useAskNumbers()
  const [text, setText] = useState('')
  const [scope, setScope] = useState<NumbersScope>('team')
  const [when, setWhen] = useState<NumbersWhen>('now')
  const answerBox = useRef<HTMLDivElement>(null)
  const fieldId = useId()
  const whenId = useId()
  const answerId = useId()

  const answer: NumbersAnswer | undefined = ask.data
  const asked = ask.variables
  const typed = Boolean(asked?.text)
  const busyKey = ask.isPending ? (asked?.question ?? null) : null

  const send = (body: NumbersAsk): void => {
    ask.mutate(body, {
      onSuccess: (got) => {
        // The words may have asked for my own, or for a week ago: the controls follow the answer.
        if (got.status === 'answered') {
          if (got.scope) setScope(got.scope)
          if (got.when) setWhen(got.when)
        }
      },
    })
  }

  // The answer, the wait or the failure comes into view where the list is long (a phone).
  const shows = ask.isPending || ask.isError || answer !== undefined
  useEffect(() => {
    if (shows) answerBox.current?.scrollIntoView?.({ block: 'nearest' })
  }, [shows, answer, ask.isPending])

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const words = text.trim()
    if (words === '' || ask.isPending) return
    send(askBody({ text: words }, scope, when))
  }

  const pick = (question: NumbersQuestion): void => {
    if (ask.isPending) return
    send(askBody({ question: question.key }, scope, when))
  }

  /** A change of whose numbers or when asks the last answered question again, by its key. */
  const again = (nextScope: NumbersScope, nextWhen: NumbersWhen): void => {
    const key = answer?.status === 'answered' ? answer.question : null
    if (key && !ask.isPending) send(askBody({ question: key }, nextScope, nextWhen))
  }

  const justMeReason = list.just_me ? null : dashboardWords.NO_HUBSPOT_USER
  // A Viewer picks from the list and can't type a question. Not sent (an older server): can.
  const canType = list.can_type !== false
  // What can be asked: the list, or what the answer says it can answer for this person now.
  const questions =
    answer && answer.can_answer.length > 0 && list.questions.length === 0
      ? answer.can_answer
      : list.questions

  return (
    <div className="flex flex-col gap-5 px-4 pb-6">
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        {canType ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fieldId}>{YOUR_QUESTION}</Label>
            <div className="flex items-center gap-2">
              <Input
                id={fieldId}
                value={text}
                maxLength={list.text_max}
                placeholder={QUESTION_HINT}
                autoComplete="off"
                enterKeyHint="send"
                onChange={(event) => {
                  setText(event.target.value)
                }}
              />
              <Button
                type="submit"
                className="shrink-0 touch:h-11 aria-disabled:opacity-50"
                aria-disabled={text.trim() === '' || ask.isPending || undefined}
              >
                {ASK}
              </Button>
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <ScopeSwitch
            value={scope}
            justMeReason={justMeReason}
            onChange={(next) => {
              setScope(next)
              again(next, when)
            }}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span id={whenId} className="text-caption text-muted-foreground">
              {AS_OF}
            </span>
            <Segmented
              options={WHEN_OPTIONS}
              value={when}
              size="sm"
              aria-labelledby={whenId}
              onChange={(next) => {
                setWhen(next)
                again(scope, next)
              }}
            />
          </div>
        </div>
      </form>

      <div
        ref={answerBox}
        role="region"
        aria-labelledby={answerId}
        aria-live="polite"
        aria-atomic="true"
        aria-busy={ask.isPending || undefined}
        data-slot="numbers-answer-box"
        className={cn('scroll-mt-4', shows && 'rounded-lg border bg-card p-4')}
      >
        <h3 id={answerId} className="sr-only">
          {ANSWER}
        </h3>
        {ask.isPending ? (
          typed ? (
            // AI may read a typed question: its own piece, and never "Loading". The region around
            // it is the live one, so the piece keeps quiet.
            <AiWorking state="working" verb="Reading" subject={AI_SUBJECT} announce={false} />
          ) : (
            <Pending label={COUNTING}>
              <SkeletonLines count={2} />
            </Pending>
          )
        ) : ask.isError ? (
          <ErrorState
            error={ask.error}
            context={ASK_FAILED}
            onRetry={() => {
              if (asked) send(asked)
            }}
          />
        ) : answer ? (
          <NumbersAnswerView answer={answer} onOpenReport={onClose} />
        ) : null}
      </div>

      {questions.length > 0 ? (
        <QuestionList
          lead={list.lead}
          questions={questions}
          onPick={pick}
          busy={busyKey}
          waiting={ask.isPending}
        />
      ) : (
        <div className="flex flex-col gap-1">
          <p className="font-serif text-ui text-foreground">{list.note?.trim() || NO_QUESTIONS}</p>
          {list.note?.trim() ? null : (
            <p className="text-caption text-muted-foreground">{NO_QUESTIONS_NEXT}</p>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * The button, and its panel. Nothing until the server says Ask your numbers is switched on: no
 * button while the list is read, when it can't be read, or while the helper is off.
 */
export function AskNumbers({ className }: { className?: string }) {
  const list = useNumbersList()
  const [open, setOpen] = useState(false)
  const phone = useMediaQuery(PHONE)
  const field = useRef<HTMLDivElement>(null)
  if (!list.data?.enabled) return null
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-slot="ask-numbers"
          className={cn('shrink-0 touch:h-11', className)}
        >
          <MessageCircleQuestion aria-hidden="true" />
          {list.data.title.trim() || ASK_YOUR_NUMBERS}
        </Button>
      </SheetTrigger>
      <SheetContent
        ref={field}
        side={phone ? 'bottom' : 'right'}
        className={cn(
          'gap-0 overflow-y-auto',
          phone ? 'max-h-[85dvh]' : 'data-[side=right]:w-full data-[side=right]:sm:max-w-md',
        )}
        // The box takes the focus, so a question can be typed at once.
        onOpenAutoFocus={(event) => {
          const box = field.current?.querySelector<HTMLInputElement>('input')
          if (box) {
            event.preventDefault()
            box.focus()
          }
        }}
      >
        <SheetHeader className="pr-12">
          <SheetTitle>{list.data.title.trim() || ASK_YOUR_NUMBERS}</SheetTitle>
          <SheetDescription>{list.data.can_type === false ? PICK_HOW : ASK_HOW}</SheetDescription>
        </SheetHeader>
        <AskBody
          list={list.data}
          onClose={() => {
            setOpen(false)
          }}
        />
      </SheetContent>
    </Sheet>
  )
}
