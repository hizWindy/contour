/**
 * Remind (PLAN-V38 T3-4): one more reminder by email, with a link to their drafts, once a day.
 * The button becomes "Reminded" at once, and keeps the focus where it was, so the keyboard isn't
 * thrown to the top of the page. Someone else may have reminded them first: then it says so in
 * the server's plain words, and shows "Reminded" too.
 */
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useRemind, type StrategyPerson } from '@/api/hooks/strategy-updates'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { UPDATE_ICONS } from './icons'
import { REMIND, REMINDED } from './words'

/**
 * A busy Remind keeps the focus (DESIGN.md "A busy button keeps the focus"): dimmed and marked off
 * with `aria-disabled` while it goes, never `disabled`, and a second press sends nothing.
 */
const WAITS = 'aria-disabled:opacity-50'

export function RemindButton({
  person,
  reminded,
  words = REMIND,
  className,
}: {
  person: StrategyPerson
  /** Reminded today already: the mark, not the button. */
  reminded: boolean
  /** The button's words: "Remind", or the tile's "Remind Jo". */
  words?: string
  className?: string
}) {
  const remind = useRemind()
  const [done, setDone] = useState(false)
  const [focusMark, setFocusMark] = useState(false)
  const mark = useRef<HTMLSpanElement>(null)
  const going = useRef(false)
  useEffect(() => {
    if (focusMark) mark.current?.focus()
  }, [focusMark])

  if (reminded || done) {
    return (
      <span
        ref={mark}
        role="status"
        tabIndex={-1}
        data-slot="reminded"
        className={cn(
          'inline-flex items-center gap-1.5 text-ui text-muted-foreground outline-none',
          className,
        )}
      >
        <UPDATE_ICONS.reminded aria-hidden="true" className="size-4" />
        {REMINDED}
      </span>
    )
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn(WAITS, className)}
      aria-disabled={remind.isPending || undefined}
      aria-label={words === REMIND ? `${REMIND} ${person.name}` : undefined}
      onClick={(event) => {
        if (going.current) return
        going.current = true
        const hadFocus = event.currentTarget === document.activeElement
        remind.mutate(person.id, {
          onSettled: () => {
            going.current = false
          },
          onSuccess: () => {
            setDone(true)
            setFocusMark(hadFocus)
          },
          onError: (problem) => {
            if (problem.code === 'already_reminded') {
              setDone(true)
              setFocusMark(hadFocus)
              toast(problem.detail ?? problem.title)
              return
            }
            toast.error(problem.title, { description: problem.detail ?? undefined })
          },
        })
      }}
    >
      <UPDATE_ICONS.remind aria-hidden="true" />
      {words}
    </Button>
  )
}
