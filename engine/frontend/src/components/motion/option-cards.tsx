/**
 * Option cards: one choice from a few, each with a title and one line on what it does, like the
 * Start page's "What to do" (PLAN-V21 T3-1). `Segmented` stays for 2 or 3 short choices; these are
 * for choices whose names are long or need their line, which a sliding row would cut.
 *
 * - **Layout:** one column on a phone, two from 640px wide, as long as the cards' own box has room
 *   for two (30rem). On a laptop the form beside the cost card can be narrow, and two cards of
 *   about 160px would wrap every word, so they stay in one column there.
 * - **Keyboard:** it is a radio group. Tab lands on the picked card. The arrows (and Home and End)
 *   move the focus between the cards without picking, and Space or Enter picks the focused card.
 *   Picking swaps the form below, so it waits for the person's own key, never for an arrow. With
 *   `arrowsPick` an arrow picks, as in a `Segmented` beside it: for a choice that swaps no form,
 *   like a meeting's platform (PLAN-V41 T2-11).
 * - **Look:** a picked card takes the accent's tint and ink, with a tick that grows in on the
 *   `soft` spring, like a picked chip (DESIGN.md "The accent"). A card shrinks to 0.98 while it is
 *   held (`usePress`). With reduced motion the tick simply appears, and nothing presses.
 * - **Words:** a screen reader hears the title as the card's name and the line as its description.
 *   A card may be its title alone, like a head start's free time (PLAN-V38 T6-5).
 * - **An icon** is a card's own mark, like a platform's (PLAN-V41 T2-8): before the title where the
 *   cards are one under another, and over it where they are in a row, so a long title keeps its
 *   one line. It is for the eye only. The title says what it is.
 */
import { Check } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useId, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { focusRadio, handleRovingKey } from './roving'
import { INSTANT, springs } from './springs'
import { usePress } from './use-press'
import { useStill } from './use-still'

export interface OptionCard<T extends string = string> {
  value: T
  title: string
  /** One line on what the choice does. Left out, the card is its title alone, like a free time. */
  description?: string
  /** Its own mark, 20px. All the cards of a group have one, or none has. */
  icon?: ReactNode
  disabled?: boolean
}

/**
 * Where each part of a card with an icon goes: beside it on a phone, under it in a row. Three of
 * them have room in a row from 28rem, which is the Assistant's meeting card (`platforms.tsx`).
 */
const WITH_ICON = {
  card: 'grid grid-cols-[1.25rem_minmax(0,1fr)_1rem] content-start items-start gap-x-3 gap-y-1 sm:@min-[28rem]:grid-cols-[minmax(0,1fr)_1rem]',
  icon: 'row-span-2 sm:@min-[28rem]:row-span-1',
  title: 'sm:@min-[28rem]:col-span-2 sm:@min-[28rem]:row-start-2',
  tick: 'sm:@min-[28rem]:col-start-2 sm:@min-[28rem]:row-start-1',
  line: 'col-start-2 sm:@min-[28rem]:col-span-2 sm:@min-[28rem]:col-start-1',
} as const

export interface OptionCardsProps<T extends string = string> {
  options: readonly OptionCard<T>[]
  value: T | null
  onChange: (value: T) => void
  /** An arrow picks the card that it moves to. Left out: it only moves the focus. */
  arrowsPick?: boolean
  /** One of these names the group for a screen reader. */
  'aria-label'?: string
  'aria-labelledby'?: string
  className?: string
}

export function OptionCards<T extends string = string>({
  options,
  value,
  onChange,
  arrowsPick = false,
  className,
  ...labels
}: OptionCardsProps<T>) {
  const id = useId()
  const still = useStill()
  const press = usePress()
  const group = useRef<HTMLDivElement>(null)
  const disabled = options.map((option) => Boolean(option.disabled))
  const hasChecked = options.some((option) => option.value === value)
  const firstEnabled = disabled.indexOf(false)

  return (
    <div className="@container">
      <div
        ref={group}
        role="radiogroup"
        aria-label={labels['aria-label']}
        aria-labelledby={labels['aria-labelledby']}
        data-slot="option-cards"
        className={cn('grid gap-2 sm:@min-[30rem]:grid-cols-2', className)}
      >
        {options.map((option, index) => {
          const checked = option.value === value
          const titleId = `${id}-${String(index)}-title`
          const lineId = `${id}-${String(index)}-line`
          const title = (
            <span
              id={titleId}
              className={cn(
                'min-w-0 text-ui font-semibold',
                checked ? 'text-accent-ink' : 'text-foreground',
                option.icon && WITH_ICON.title,
              )}
            >
              {option.title}
            </span>
          )
          const tick = (
            <span
              aria-hidden="true"
              className={cn(
                'grid size-4 shrink-0 place-items-center',
                option.icon && WITH_ICON.tick,
              )}
            >
              <AnimatePresence initial={false}>
                {checked ? (
                  <m.span
                    key="tick"
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{
                      scale: 1,
                      opacity: 1,
                      transition: still ? INSTANT : springs.soft,
                    }}
                    exit={{ scale: 0, opacity: 0, transition: still ? INSTANT : springs.exit }}
                    className="grid place-items-center text-accent-ink"
                  >
                    <Check className="size-4 stroke-2" />
                  </m.span>
                ) : null}
              </AnimatePresence>
            </span>
          )
          return (
            <m.button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-labelledby={titleId}
              aria-describedby={option.description ? lineId : undefined}
              tabIndex={checked || (!hasChecked && index === firstEnabled) ? 0 : -1}
              disabled={option.disabled}
              onClick={() => {
                onChange(option.value)
              }}
              onKeyDown={(event) => {
                // The arrows only move the focus, unless they pick (`arrowsPick`). Space and Enter
                // press the button, which picks.
                handleRovingKey(event, index, disabled, (target) => {
                  focusRadio(group.current, target)
                  const landed = options[target]
                  if (arrowsPick && landed) onChange(landed.value)
                })
              }}
              {...press}
              data-slot="option-card"
              className={cn(
                'min-w-0 rounded-lg border px-4 py-3 text-left transition-colors',
                option.icon ? WITH_ICON.card : 'flex flex-col gap-1',
                checked
                  ? 'border-accent-strong bg-accent-soft'
                  : 'border-input bg-card hover:bg-muted',
                'disabled:pointer-events-none disabled:opacity-50',
              )}
            >
              {option.icon ? (
                <>
                  <span aria-hidden="true" className={WITH_ICON.icon}>
                    {option.icon}
                  </span>
                  {title}
                  {tick}
                </>
              ) : (
                <span className="flex items-start justify-between gap-2">
                  {title}
                  {tick}
                </span>
              )}
              {option.description ? (
                <span
                  id={lineId}
                  className={cn(
                    'text-caption text-pretty text-muted-foreground',
                    option.icon && WITH_ICON.line,
                  )}
                >
                  {option.description}
                </span>
              ) : null}
            </m.button>
          )
        })}
      </div>
    </div>
  )
}
