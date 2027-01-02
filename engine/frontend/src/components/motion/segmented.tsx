/**
 * A segmented control: one choice from a few, side by side, like "Every 2 weeks, Every 30 days,
 * Custom" or a chart's range. The highlight behind the chosen segment slides to the new one
 * (a layout animation on the `snappy` spring). It works as a radio group: the arrows move the
 * choice, Home and End jump to the ends, and only the chosen segment is in the Tab order.
 *
 * On a phone the row scrolls sideways rather than wrapping (`scroll`), and the chosen segment is
 * scrolled into view. On touch each segment is at least 44 by 44px, a short one like "25" too
 * (DESIGN.md "Touch", PLAN-V33 T5-5).
 *
 * The highlight is the accent's tint with the accent's ink on it (DESIGN.md "The accent"). With
 * reduced motion the highlight simply appears under the new choice.
 *
 * A choice the page also has a key for shows it (`shortcut`, like Calendar's D, W and M, PLAN-V41
 * choice 28). The page listens for the key; this only says which one it is.
 */
import type { LucideIcon } from 'lucide-react'
import { m } from 'motion/react'
import { useEffect, useId, useRef } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'
import { focusRadio, handleRovingKey } from './roving'
import { springs } from './springs'
import { useStill } from './use-still'

export interface SegmentedOption<T extends string = string> {
  value: T
  label: string
  icon?: LucideIcon
  /** The key that picks it, like "D": shown beside the word, except on a touch screen. */
  shortcut?: string
  disabled?: boolean
  onPointerEnter?: () => void
  onFocus?: () => void
}

export interface SegmentedProps<T extends string = string> {
  options: readonly SegmentedOption<T>[]
  value: T | '' | null
  onChange: (value: T) => void
  /** One of these names the group for a screen reader. */
  'aria-label'?: string
  'aria-labelledby'?: string
  /** A line that says more, like why a choice is greyed out. */
  'aria-describedby'?: string
  /** `sm` for a toolbar; the default is the control height (36px, 44px on touch). */
  size?: 'default' | 'sm'
  /** The row scrolls sideways when it is too wide for the screen, instead of wrapping. */
  scroll?: boolean
  className?: string
  id?: string
}

export function Segmented<T extends string = string>({
  options,
  value,
  onChange,
  size = 'default',
  scroll = true,
  className,
  id,
  ...labels
}: SegmentedProps<T>) {
  const still = useStill()
  const layoutId = `segmented-${useId()}`
  const group = useRef<HTMLDivElement>(null)
  const disabled = options.map((option) => Boolean(option.disabled))
  const hasChecked = options.some((option) => option.value === value)
  const firstEnabled = disabled.findIndex((item) => !item)

  // The chosen segment stays in view when the row scrolls sideways (a phone). It is done on the
  // next frame, and only along the row, when the row overflows. `scrollIntoView` in the effect also
  // scrolled the page, and made the browser lay the whole page out in the middle of the click,
  // before the new view had been drawn once (Improvements 1, #10: 108ms at 4x CPU on History).
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const row = group.current
      const picked = row?.querySelector<HTMLElement>('[aria-checked=true]')
      if (!row || !picked || row.scrollWidth <= row.clientWidth) return
      const box = row.getBoundingClientRect()
      const chosen = picked.getBoundingClientRect()
      if (chosen.left < box.left) row.scrollLeft -= box.left - chosen.left
      else if (chosen.right > box.right) row.scrollLeft += chosen.right - box.right
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [value])

  return (
    <div
      ref={group}
      id={id}
      role="radiogroup"
      aria-label={labels['aria-label']}
      aria-labelledby={labels['aria-labelledby']}
      aria-describedby={labels['aria-describedby']}
      data-slot="segmented"
      className={cn(
        'inline-flex max-w-full gap-0.5 rounded-lg border bg-card p-0.5',
        scroll && 'overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {options.map((option, index) => {
        const checked = option.value === value
        const Icon = option.icon
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-keyshortcuts={option.shortcut}
            tabIndex={checked || (!hasChecked && index === firstEnabled) ? 0 : -1}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            onPointerEnter={option.onPointerEnter}
            onFocus={option.onFocus}
            onKeyDown={(event) =>
              handleRovingKey(event, index, disabled, (target) => {
                const next = options[target]
                if (next) {
                  onChange(next.value)
                  focusRadio(group.current, target)
                }
              })
            }
            className={cn(
              'relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md px-3 text-ui whitespace-nowrap transition-colors touch:min-h-11 touch:min-w-11',
              size === 'sm' ? 'min-h-7' : 'min-h-8',
              checked
                ? 'font-semibold text-accent-ink'
                : 'text-muted-foreground hover:text-foreground',
              'disabled:pointer-events-none disabled:opacity-50',
            )}
          >
            {checked ? (
              still ? (
                <span aria-hidden="true" className="absolute inset-0 rounded-md bg-accent-soft" />
              ) : (
                <m.span
                  aria-hidden="true"
                  layoutId={layoutId}
                  transition={springs.snappy}
                  className="absolute inset-0 rounded-md bg-accent-soft"
                />
              )
            ) : null}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon ? <Icon aria-hidden="true" className="size-4" /> : null}
              {option.label}
              {option.shortcut ? (
                <Kbd aria-hidden="true" className="h-5 min-w-5 px-1 touch:hidden">
                  {option.shortcut}
                </Kbd>
              ) : null}
            </span>
          </button>
        )
      })}
    </div>
  )
}
