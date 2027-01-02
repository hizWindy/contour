/**
 * "Join" (PLAN-V41 T2-8, choice 22): opens my own online meeting. It shows wherever Contour shows
 * that meeting: an event's small card, its row in the day list and the meeting's panel (all three in
 * `BookedActions`), a row of Table, a card on Board, and the brief. The link's rules are `join.ts`.
 *
 * It leaves Contour, so it opens in a new tab, and a screen reader hears that. Nothing shows when
 * there is nothing to join.
 */
import { Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { JOIN } from './view-words'

export interface JoinLinkProps {
  /** From `join.ts`. Null: nothing to join, so nothing shows. */
  href: string | null
  /** The meeting, for a screen reader: "Join: Northwind, Wed 2:00 pm". */
  context: string
  /** A small button, or a word on a line of other words, as in Table. */
  look?: 'button' | 'word'
  /** Runs before it opens, like closing the small card it is in. */
  onPress?: () => void
  className?: string
}

export function JoinLink({ href, context, look = 'button', onPress, className }: JoinLinkProps) {
  if (href === null) return null
  const link = (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      data-slot="join"
      // A link can be dragged, and nothing on Board can.
      draggable={false}
      className={cn(
        look === 'word' &&
          // Its room to press is a little more than the word, and as tall as its row on touch.
          '-mx-1 shrink-0 rounded-sm px-1 py-0.5 font-semibold underline underline-offset-4 hover:text-muted-foreground touch:-my-3 touch:py-3',
        className,
      )}
      onClick={(event) => {
        // In a row that opens the meeting, a press here only joins it.
        event.stopPropagation()
        onPress?.()
      }}
    >
      {look === 'button' ? <Video aria-hidden="true" /> : null}
      {JOIN}
      <span className="sr-only">: {context} (opens in a new tab)</span>
    </a>
  )
  if (look === 'word') return link
  return (
    <Button asChild variant="outline" size="sm">
      {link}
    </Button>
  )
}
