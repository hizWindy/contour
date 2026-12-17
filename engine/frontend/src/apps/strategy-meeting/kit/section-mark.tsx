/**
 * A section's colour mark (PLAN-V38 choice 33; TBC at Al-khair's look, A3): a short bar, 4 by
 * 16px, beside the section's written name, in the colour the team knows from its sheet.
 *
 * - **now:** this quarter ("To handover/strategy this quarter", "To contract this quarter").
 * - **next:** next quarter.
 * - **focus:** "Focus follow-up projects".
 *
 * It is decoration: the name beside it always says which section it is, so a screen reader
 * skips it. Never a fill, a status, a result or a button (DESIGN.md "Colour").
 */
import { cn } from '@/lib/utils'

export type SectionTone = 'now' | 'next' | 'focus'

const TONES: Record<SectionTone, string> = {
  now: 'bg-section-now',
  next: 'bg-section-next',
  focus: 'bg-section-focus',
}

export function SectionMark({ tone, className }: { tone: SectionTone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="section-mark"
      data-tone={tone}
      className={cn('inline-block h-4 w-1 shrink-0 rounded-xs', TONES[tone], className)}
    />
  )
}
