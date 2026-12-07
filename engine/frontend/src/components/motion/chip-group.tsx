/**
 * Chips you tap to pick: cities, weekdays, a run's signs. A picked chip gets the accent's tint,
 * its ink and a tick that grows in on the `soft` spring (the one place with a very small bounce).
 * A chip shrinks to 0.98 while it is held (`usePress`). Unpicking fades the tick in 150ms.
 *
 * **Room for the tick is made when it comes** (17 Nov 2026, Al-khair's phone screenshots): a chip
 * that isn't picked has the same space on both sides of its label, so the label sits in the middle
 * (it used to keep a blank gap where the tick goes, which pushed every label to the right). A
 * picked chip grows by the tick's width, and the chips beside it glide to their new places (a
 * transform, `layout="position"`), so nothing jumps.
 *
 * Three modes. `many` (the default) picks any number: each chip is a button with `aria-pressed`,
 * and Tab moves between them. `one` picks exactly one, like radio buttons: the arrows move the
 * choice, and only the chosen chip is in the Tab order. `one-or-none` picks one or none, like a
 * call's outcome: picking a chip lets go of the other, and a second press on the picked chip lets
 * go of it. A radio button can't be unpicked, so these chips are pressed buttons, as in `many`,
 * and Tab moves between them. In every mode, `value` is the list of picked values (one item at
 * most in `one` and `one-or-none`), so a page keeps one shape of state.
 *
 * With `hints`, each chip's description also shows in a tooltip (the roles an industry hires, on
 * Start a run).
 *
 * With reduced motion the tick simply appears, and nothing presses.
 */
import { Check, type LucideIcon } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { useRef } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { focusRadio, handleRovingKey } from './roving'
import { INSTANT, springs } from './springs'
import { usePress } from './use-press'
import { useStill } from './use-still'

export interface ChipOption<T extends string = string> {
  value: T
  label: string
  icon?: LucideIcon
  disabled?: boolean
  /** A short hint, read by a screen reader with the label. */
  description?: string
}

export interface ChipGroupProps<T extends string = string> {
  options: readonly ChipOption<T>[]
  value: readonly T[]
  onChange: (value: T[]) => void
  mode?: 'many' | 'one' | 'one-or-none'
  'aria-label'?: string
  'aria-labelledby'?: string
  /** The id of a line that describes the whole group, like an error under it. */
  'aria-describedby'?: string
  /**
   * Show each chip's `description` in a tooltip too, when the pointer rests on it or the keyboard
   * reaches it, as a button's note does (DESIGN.md "Hints"). A tap never opens it.
   */
  hints?: boolean
  className?: string
  id?: string
}

export function ChipGroup<T extends string = string>({
  options,
  value,
  onChange,
  mode = 'many',
  hints = false,
  className,
  id,
  ...labels
}: ChipGroupProps<T>) {
  const still = useStill()
  const press = usePress()
  const group = useRef<HTMLDivElement>(null)
  const disabled = options.map((option) => Boolean(option.disabled))
  const one = mode === 'one'
  // In `one` mode with nothing picked yet, the first enabled chip holds the Tab stop.
  const firstEnabled = disabled.indexOf(false)

  function toggle(option: ChipOption<T>) {
    if (one) {
      onChange([option.value])
      return
    }
    if (mode === 'one-or-none') {
      onChange(value.includes(option.value) ? [] : [option.value])
      return
    }
    onChange(
      value.includes(option.value)
        ? value.filter((v) => v !== option.value)
        : [...value, option.value],
    )
  }

  return (
    <div
      ref={group}
      id={id}
      role={one ? 'radiogroup' : 'group'}
      aria-label={labels['aria-label']}
      aria-labelledby={labels['aria-labelledby']}
      aria-describedby={labels['aria-describedby']}
      data-slot="chip-group"
      className={cn('flex flex-wrap gap-2', className)}
    >
      {options.map((option, index) => {
        const picked = value.includes(option.value)
        const Icon = option.icon
        const tabStop = one
          ? picked || (value.length === 0 && index === firstEnabled)
            ? 0
            : -1
          : undefined
        const chip = (
          <m.button
            key={option.value}
            type="button"
            role={one ? 'radio' : undefined}
            aria-checked={one ? picked : undefined}
            aria-pressed={one ? undefined : picked}
            aria-description={option.description}
            tabIndex={tabStop}
            disabled={option.disabled}
            onClick={() => toggle(option)}
            onKeyDown={
              one
                ? (event) =>
                    handleRovingKey(event, index, disabled, (target) => {
                      const next = options[target]
                      if (next) {
                        onChange([next.value])
                        focusRadio(group.current, target)
                      }
                    })
                : undefined
            }
            // A chip that moves because another one grew glides there (a transform).
            layout={still ? false : 'position'}
            {...press}
            transition={still ? undefined : { ...press.transition, layout: springs.snappy }}
            className={cn(
              // A label wider than the row (a long industry on a phone) wraps inside its chip
              // instead of running out of the card; any other chip stays on one line.
              'inline-flex min-h-8 max-w-full items-center justify-center gap-1.5 rounded-md border px-3 py-1 text-left text-ui transition-colors touch:min-h-11',
              picked
                ? 'border-accent-strong bg-accent-soft pl-2.5 font-semibold text-accent-ink'
                : 'border-input bg-card text-foreground hover:bg-muted',
              'disabled:pointer-events-none disabled:opacity-50',
            )}
          >
            <AnimatePresence initial={false}>
              {picked ? (
                <m.span
                  key="tick"
                  aria-hidden="true"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1, transition: still ? INSTANT : springs.soft }}
                  exit={{ scale: 0, opacity: 0, transition: still ? INSTANT : springs.exit }}
                  className="grid size-3.5 shrink-0 place-items-center"
                >
                  <Check className="size-3.5 stroke-2" />
                </m.span>
              ) : null}
            </AnimatePresence>
            {Icon ? <Icon aria-hidden="true" className="size-4" /> : null}
            {option.label}
          </m.button>
        )
        if (!hints || !option.description) {
          return chip
        }
        // A short wait, so moving across the chips to pick one doesn't flash every hint.
        return (
          <Tooltip key={option.value} delayDuration={600}>
            <TooltipTrigger asChild>{chip}</TooltipTrigger>
            <TooltipContent>{option.description}</TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
