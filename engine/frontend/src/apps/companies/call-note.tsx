/**
 * A call note is a quote from a source: in the serif, with a line at its side (DESIGN.md "Type").
 * A long word in one, like a meeting link, breaks onto the next line, so it never pushes the page
 * wider than the screen (PLAN-V40 T4-1).
 *
 * With `lines` it is a short note (PLAN-V40 T4-2, a company's Activity): that many lines, then
 * "More" (`more-text.tsx`).
 */
import { cn } from '@/lib/utils'
import { MoreText, type MoreTextProps } from './more-text'

const LOOK = 'border-l-2 border-border pl-3 font-serif text-ui text-foreground'

export interface CallNoteProps {
  text: string
  /** Fold it to this many lines, with "More" when some is hidden. Left out: the whole note. */
  lines?: MoreTextProps['lines']
  /** With `lines`: what "More" is more of, for a screen reader. */
  about?: string
  className?: string
}

export function CallNote({ text, lines, about = 'of the call note', className }: CallNoteProps) {
  if (lines) {
    return (
      <MoreText quote text={text} lines={lines} about={about} className={cn(LOOK, className)} />
    )
  }
  return (
    <blockquote className={cn(LOOK, '[overflow-wrap:anywhere] whitespace-pre-line', className)}>
      {text}
    </blockquote>
  )
}
