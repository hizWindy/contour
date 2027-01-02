/** J, K and Enter in words, for someone with a keyboard: what they do in the look on the screen. */
import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/utils'
import { ENTER_HINT } from './view-words'

export function KeysHint({
  move,
  className,
}: {
  /** What J and K do: "Next and previous event". */
  move: string
  className?: string
}) {
  return (
    <span
      data-slot="keys-hint"
      className={cn(
        'inline-flex items-center gap-1.5 text-caption whitespace-nowrap text-muted-foreground touch:hidden',
        className,
      )}
    >
      <Kbd>J</Kbd>
      <Kbd>K</Kbd>
      <span>{move}</span>
      <Kbd className="ml-2">Enter</Kbd>
      <span>{ENTER_HINT}</span>
    </span>
  )
}
