/**
 * Talk about these first (PLAN-V38 choice 14): up to 4 cards, by the rules (a date that passed, a
 * date that moved twice, weeks with no activity, no next action, a late action), in the server's
 * order. Each card has its section's colour mark, the company, code's reasons, and AI's question to
 * ask the rep when AI task 2 is on and has written one ("Ask Jo: Has the board signed off the budget?").
 *
 * - **The company's name opens the project's panel** (PLAN-V40 choice 45). It is the card's one
 *   way in, and a click anywhere else on the card reaches it too, as when the card was one button.
 * - **One button a card,** chosen by its first reason (`card-fix.ts`): "Set a new date" and "Add a
 *   next action" open a small form in the card (`card-form.tsx`), "Prep a call" opens the company's
 *   call prep, and "Open the action" opens the project's panel on its Actions tab, on this page
 *   (exactly that project's actions: K-REVIEW finding 9). Only for someone who may change
 *   the project; everyone else sees the card with no button. One form is open at a time.
 * - **A card's save** is the check, 5 seconds with Undo, then the save (`use-card-save.tsx`). The
 *   card says so while it waits, in place of its button.
 * - **AI's questions carry the AI-made mark,** once, by the heading, only while one shows. With AI
 *   off, the cards keep code's reasons and nothing says AI.
 * - **Solid cards** (choice 32), in a row of 4 on a wide box, 2 on a tablet and 1 on a phone, by the
 *   box and not the screen.
 * - **None this week:** one quiet line, so the page keeps its shape.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import type { StrategyCard, StrategyProjects } from '@/api/hooks/strategy-projects'
import type { StrategyPerson } from '@/api/hooks/strategy-updates'
import { useIsViewer } from '@/auth/can'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { useNextStepAccess } from '@/components/next-step'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ICONS, SECTION_TONES, SectionMark } from '../kit'
import { cardName, fixOf, peopleOf, repToStart, type CardChange, type CardFix } from './card-fix'
import { CardForm } from './card-form'
import { FIX_WORDS, fixLabel, waitingWords } from './card-words'
import { allProjects, findProject } from './model'
import type { PanelTab } from './panel-tab'
import { useCardSaves, type CardStart } from './use-card-save'
import { askWords, NOTHING_FIRST, TALK_FIRST, TALK_FIRST_LINE } from './words'

export interface TalkFirstProps {
  list: StrategyProjects
  /** The open project, so its card shows it is open. */
  openId: string | null
  /** Opens a project's panel: on Status, or on a tab ("Open the action": Actions). */
  onOpen: (projectId: string, tab?: PanelTab) => void
}

/** The card whose form is open, with what it starts from. */
interface OpenForm {
  projectId: string
  initial: CardChange | null
  takeFocus: boolean
}

/** Where the focus goes once the cards are drawn again: a card's name, or its button. */
interface FocusNext {
  projectId: string
  part: 'name' | 'fix'
}

type FormFix = Extract<CardFix, { kind: 'date' | 'next_action' }>

function isForm(fix: CardFix): fix is FormFix {
  return fix.kind === 'date' || fix.kind === 'next_action'
}

export function TalkFirst({ list, openId, onOpen }: TalkFirstProps) {
  const headingId = useId()
  const cards = list.cards
  const asks = cards.some((card) => card.question && card.ask)
  const viewer = useIsViewer()
  const access = useNextStepAccess()
  const signIn = useMe().data
  const me: StrategyPerson | null =
    signIn?.state === 'signed_in' ? { id: signIn.user.id, name: signIn.user.name } : null
  const [form, setForm] = useState<OpenForm | null>(null)
  const focusNext = useRef<FocusNext | null>(null)
  const saves = useCardSaves({
    // Undo, or a save that was refused: the form opens again with what was typed, unless
    // another card's form is open. Undo takes the focus there; a refused save leaves it.
    onBack: (projectId, change, by) => {
      setForm((open) => open ?? { projectId, initial: change, takeFocus: by === 'undo' })
    },
  })

  // The focus follows a form that closed: to the card's button, or to its name once it waits.
  useEffect(() => {
    const next = focusNext.current
    if (!next) return
    focusNext.current = null
    document
      .querySelector<HTMLElement>(
        `[data-card-id="${CSS.escape(next.projectId)}"] [data-card-${next.part}]`,
      )
      ?.focus()
  })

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
              const id = card.project_id
              const project = findProject(list, id) ?? null
              const fix = fixOf(card, project, access, viewer)
              const wait = saves.waits.get(id) ?? null
              let act: ReactNode = null
              if (wait) {
                act = (
                  <p
                    data-slot="card-wait"
                    className="relative z-10 text-caption text-pretty text-muted-foreground"
                  >
                    {waitingWords(wait.change)}
                  </p>
                )
              } else if (project && fix && isForm(fix) && form?.projectId === id) {
                act = (
                  <div className="relative z-10 w-full min-w-0">
                    <CardForm
                      card={card}
                      project={project}
                      fix={fix}
                      initial={form.initial}
                      takeFocus={form.takeFocus}
                      people={peopleOf(allProjects(list), [me, repToStart(project)])}
                      meId={me?.id ?? null}
                      onSave={async (change): Promise<CardStart> => {
                        const result = await saves.start(card, change)
                        if (result.held) {
                          // The hold started: the form closes, and the card says it waits.
                          focusNext.current = { projectId: id, part: 'name' }
                          setForm(null)
                        }
                        return result
                      }}
                      onClose={() => {
                        focusNext.current = { projectId: id, part: 'fix' }
                        setForm(null)
                      }}
                    />
                  </div>
                )
              } else if (fix) {
                act = (
                  <FixButton
                    card={card}
                    fix={fix}
                    onPress={() => {
                      if (fix.kind === 'action') onOpen(id, 'actions')
                      else setForm({ projectId: id, initial: null, takeFocus: true })
                    }}
                  />
                )
              }
              return (
                <li key={id} className="flex">
                  <TalkCard card={card} open={id === openId} onOpen={onOpen}>
                    {act}
                  </TalkCard>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

/**
 * One card: its mark, the name (the way into the panel), the reasons, AI's question, and under them
 * its button, its form or its wait (`children`).
 */
function TalkCard({
  card,
  open,
  onOpen,
  children,
}: {
  card: StrategyCard
  open: boolean
  onOpen: (projectId: string) => void
  children: ReactNode
}) {
  const asks = Boolean(card.question && card.ask)
  return (
    <div
      data-card-id={card.project_id}
      data-slot="talk-card"
      data-open={open || undefined}
      className="relative flex w-full min-w-0 flex-col items-start gap-1.5 rounded-lg border bg-card p-4 transition-colors has-[[data-card-name]:hover]:bg-muted/50 data-open:border-primary data-open:bg-selected"
    >
      <span className="flex max-w-full items-center gap-2">
        <SectionMark tone={SECTION_TONES[card.section]} />
        <button
          type="button"
          data-card-name=""
          aria-haspopup="dialog"
          aria-current={open || undefined}
          onClick={() => {
            onOpen(card.project_id)
          }}
          onKeyDown={(event) => {
            // A key still held from the form's Save never opens the panel.
            if (event.repeat) event.preventDefault()
          }}
          // The whole card reaches it, as when the card was one button; its own parts sit above.
          className="min-w-0 rounded-sm text-left text-ui font-semibold break-words after:absolute after:inset-0 after:rounded-lg after:content-['']"
        >
          {cardName(card)}
        </button>
      </span>
      {card.reasons.map((reason) => (
        <span
          key={`${reason.kind}-${reason.words}`}
          className="text-caption text-pretty text-muted-foreground"
        >
          {reason.words}
        </span>
      ))}
      {asks && card.ask && card.question ? (
        <span className="mt-auto pt-1 text-ui font-semibold text-pretty text-foreground">
          {askWords(card.ask.name, card.question)}
        </span>
      ) : null}
      {children ? (
        <div
          data-slot="card-act"
          className={cn('flex w-full min-w-0 flex-col items-start pt-1', !asks && 'mt-auto')}
        >
          {children}
        </div>
      ) : null}
    </div>
  )
}

/** A card's one button: a form's opener, the panel's Actions tab, or a link to call prep. */
function FixButton({
  card,
  fix,
  onPress,
}: {
  card: StrategyCard
  fix: CardFix
  onPress: () => void
}) {
  const label = fixLabel(fix.kind, cardName(card))
  if (fix.kind === 'prep') {
    return (
      <Button asChild variant="outline" size="sm" className="relative z-10">
        <Link to={fix.href} data-card-fix="" aria-label={label}>
          {FIX_WORDS[fix.kind]}
        </Link>
      </Button>
    )
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-card-fix=""
      aria-label={label}
      aria-haspopup={fix.kind === 'action' ? 'dialog' : undefined}
      className="relative z-10"
      onClick={onPress}
    >
      {FIX_WORDS[fix.kind]}
    </Button>
  )
}
