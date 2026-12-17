/**
 * Talk about these first (PLAN-V38 choice 14): up to 4 cards, by the rules (a date that passed, a
 * date that moved twice, weeks with no activity, no next action, a late action), in the server's
 * order. Each card has its section's colour mark, the company, code's reasons, and AI's question to
 * ask the rep when AI task 2 is on and has written one ("Ask Jo: Has the board signed off the budget?").
 * A card opens the project's panel.
 *
 * - **AI's questions carry the AI-made mark,** once, by the heading, only while one shows. With AI
 *   off, the cards keep code's reasons and nothing says AI.
 * - **Solid cards** (choice 32), in a row of 4 on a wide box, 2 on a tablet and 1 on a phone, by the
 *   box and not the screen.
 * - **None this week:** one quiet line, so the page keeps its shape.
 */
import { useId } from 'react'
import type { StrategyProjects } from '@/api/hooks/strategy-projects'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { ICONS, SectionMark } from '../kit'
import { SECTION_TONES } from './model'
import { askWords, NOTHING_FIRST, TALK_FIRST, TALK_FIRST_LINE } from './words'

export interface TalkFirstProps {
  list: StrategyProjects
  /** The open project, so its card shows it is open. */
  openId: string | null
  onOpen: (projectId: string) => void
}

export function TalkFirst({ list, openId, onOpen }: TalkFirstProps) {
  const headingId = useId()
  const cards = list.cards
  const asks = cards.some((card) => card.question && card.ask)
  return (
    <section aria-labelledby={headingId} data-slot="talk-first" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={headingId} className="flex items-center gap-2 text-section font-semibold">
          <ICONS.talkFirst aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          {TALK_FIRST}
        </h2>
        <p className="text-caption text-pretty text-muted-foreground">{TALK_FIRST_LINE}</p>
        {asks ? <AiMadeMark use className="sm:ml-auto" /> : null}
      </div>
      {cards.length === 0 ? (
        <p className="text-ui text-muted-foreground">{NOTHING_FIRST}</p>
      ) : (
        <div className="@container/talk">
          <ul className="grid gap-3 @xl/talk:grid-cols-2 @4xl/talk:grid-cols-4">
            {cards.map((card) => {
              const open = card.project_id === openId
              return (
                <li key={card.project_id} className="flex">
                  <button
                    type="button"
                    data-card-id={card.project_id}
                    aria-current={open || undefined}
                    onClick={() => {
                      onOpen(card.project_id)
                    }}
                    className="flex w-full flex-col items-start gap-1.5 rounded-lg border bg-card p-4 text-left transition-colors hover:bg-muted/50 aria-[current=true]:border-primary aria-[current=true]:bg-selected"
                  >
                    <span className="flex max-w-full items-center gap-2">
                      <SectionMark tone={SECTION_TONES[card.section]} />
                      <span className="min-w-0 text-ui font-semibold break-words">
                        {card.company_name ?? card.deal_name}
                      </span>
                    </span>
                    {card.reasons.map((reason) => (
                      <span
                        key={`${reason.kind}-${reason.words}`}
                        className="text-caption text-pretty text-muted-foreground"
                      >
                        {reason.words}
                      </span>
                    ))}
                    {card.question && card.ask ? (
                      <span className="mt-auto pt-1 text-ui font-semibold text-pretty text-foreground">
                        {askWords(card.ask.name, card.question)}
                      </span>
                    ) : null}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
