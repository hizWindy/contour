/**
 * Text held to a few lines, with "More" when some of it is hidden and "Less" to fold it again
 * (PLAN-V40 T4-2: About shows 3 lines, and a call note in Activity 2). The whole text stays on the
 * page for a screen reader and for the browser's own search: only the eye's lines are cut.
 *
 * Whether any is hidden is measured, and measured again when the box changes width, so "More" is
 * there only when it opens something. Before the first measure (and in a test, which draws
 * nothing) a text longer than the lines could ever hold counts as hidden.
 */
import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LESS, MORE } from './words'

const CLAMP = { 2: 'line-clamp-2', 3: 'line-clamp-3' } as const
/** More characters than one line holds at its widest (about 65 characters, DESIGN.md "Type"). */
const LINE_CHARS = 80

export interface MoreTextProps {
  text: string
  /** How many lines show while it is folded. */
  lines: keyof typeof CLAMP
  /** What "More" is more of, for a screen reader: "of the call note from 27 Nov". */
  about: string
  /** A quote from a source, like a call note. */
  quote?: boolean
  /** The text's own look: its size, its typeface and its colour. */
  className?: string
}

export function MoreText({ text, lines, about, quote = false, className }: MoreTextProps) {
  const [open, setOpen] = useState(false)
  const [box, setBox] = useState<HTMLElement | null>(null)
  // Null until the browser has measured it.
  const [hidden, setHidden] = useState<boolean | null>(null)
  const textId = useId()
  useEffect(() => {
    if (open || !box) return undefined
    // It answers once as it starts watching, then each time the box's width changes.
    const observer = new ResizeObserver(() => {
      setHidden(box.scrollHeight > box.clientHeight + 1)
    })
    observer.observe(box)
    return () => {
      observer.disconnect()
    }
  }, [box, open, text])
  const long = text.length > lines * LINE_CHARS || text.split('\n').length > lines
  const Text = quote ? 'blockquote' : 'p'
  return (
    <div data-slot="more-text" className="flex min-w-0 flex-col items-start gap-0.5">
      <Text
        ref={setBox}
        id={textId}
        className={cn(
          '[overflow-wrap:anywhere] whitespace-pre-line',
          !open && CLAMP[lines],
          className,
        )}
      >
        {text}
      </Text>
      {open || (hidden ?? long) ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          // In line with the text's left edge. A fingertip gets its 44px (DESIGN.md "Touch").
          className="-ml-2 text-muted-foreground touch:h-11 touch:min-w-11 touch:text-ui"
          aria-expanded={open}
          aria-controls={textId}
          onClick={() => {
            setOpen(!open)
          }}
        >
          {open ? LESS : MORE}
          <span className="sr-only"> {about}</span>
        </Button>
      ) : null}
    </div>
  )
}
