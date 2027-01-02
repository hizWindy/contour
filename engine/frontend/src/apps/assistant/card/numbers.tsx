/**
 * Ask your numbers in the Assistant (PLAN-V35 T5-5, choice 36): "How many first meetings have we
 * booked?", typed or said on any page. The command step picks one question from the fixed list,
 * code counts it with the asker's ticks, and this card shows the answer.
 *
 * - **An answer to read.** Nothing goes to HubSpot and nothing is sent, so the card has no Send, no
 *   hold and no draft: only the answer and Close. It is laid out by the same piece as Reporting's
 *   panel (`components/ask-numbers/`): the number, its period, whose it is, the server's sentence
 *   and lines, and a link that opens the report.
 * - **Not on the list** (or too many questions at once): the server's line, then "I can answer
 *   questions like…" with the questions this person may ask. A pick asks it by its key, so code
 *   counts it with no AI, and the answer takes the card's place.
 * - **No access, switched off, failed:** the server's line.
 * - **Close,** or Esc, closes it. The link to the report closes it too.
 *
 * Like "which deal?" (`deal.tsx`), it takes no turns of the voice bar's conversation (`store.ts`).
 */
import { useAskNumbers, type NumbersAnswer } from '@/api/hooks/report-helpers'
import type { AssistantCommand } from '@/api/types'
import { NumbersAnswerView } from '@/components/ask-numbers/answer'
import { QuestionList } from '@/components/ask-numbers/questions'
import { ASK_FAILED, ASK_YOUR_NUMBERS, CLOSE, COUNTING } from '@/components/ask-numbers/words'
import { ErrorState } from '@/components/error-state'
import { MicSheet, MicSheetTitle } from '@/components/motion/mic-sheet'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { toastsAbove } from '@/lib/toasts-above'

/** The card's width, as the review card's. */
const WIDTH = 'w-[min(32rem,calc(100vw-2rem))]'

/** The statuses whose answer is "pick one of these". */
const OFFERS_LIST: ReadonlySet<NumbersAnswer['status']> = new Set(['not_on_list', 'limit'])

export interface NumbersCardProps {
  command: AssistantCommand
  open: boolean
  onClose: () => void
}

export function NumbersCard({ command, open, onClose }: NumbersCardProps) {
  const ask = useAskNumbers()
  // A question picked on the card takes the first answer's place.
  const answer = ask.data ?? command.numbers ?? null
  const asked = ask.variables
  const offers = answer !== null && OFFERS_LIST.has(answer.status)
  return (
    <MicSheet
      open={open}
      opener={null}
      className={WIDTH}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <div
        data-slot="review-card"
        data-action="ask_numbers"
        className="flex max-h-[70dvh] flex-col gap-4 overflow-y-auto p-5"
      >
        <MicSheetTitle className="text-body">{ASK_YOUR_NUMBERS}</MicSheetTitle>
        <div aria-live="polite" aria-atomic="true" aria-busy={ask.isPending || undefined}>
          {ask.isPending ? (
            <Pending label={COUNTING}>
              <SkeletonLines count={2} />
            </Pending>
          ) : ask.isError ? (
            <ErrorState
              error={ask.error}
              context={ASK_FAILED}
              onRetry={() => {
                if (asked) ask.mutate(asked)
              }}
            />
          ) : answer ? (
            <NumbersAnswerView answer={answer} onOpenReport={onClose} />
          ) : (
            // A command with no answer on it: its read-back is all there is to say.
            <p className="text-ui text-pretty text-foreground">{command.read_back}</p>
          )}
        </div>
        {offers ? (
          <QuestionList
            questions={answer.can_answer}
            busy={ask.isPending ? (asked?.question ?? null) : null}
            waiting={ask.isPending}
            onPick={(question) => {
              ask.mutate({ question: question.key })
            }}
          />
        ) : null}
      </div>
      <div ref={toastsAbove} className="flex justify-end gap-2 border-t px-5 py-3">
        <Button type="button" variant="outline" size="sm" className="touch:h-11" onClick={onClose}>
          {CLOSE}
        </Button>
      </div>
    </MicSheet>
  )
}
