/**
 * A project's section on the list, as Key projects shows it (PLAN-V38 choice 33): its colour mark,
 * then its title ("To handover/strategy this quarter"), and what follows it, like the deal's name
 * on the team's rows. The title beside the mark always says the section, so the mark is
 * decoration, and a screen reader skips it.
 */
import type { StrategyUpdate } from '@/api/hooks/strategy-updates'
import { SectionMark, type SectionTone } from '../kit/section-mark'
import { SECTION_NAMES } from './words'

type SectionKey = StrategyUpdate['section']

/** Each section's colour mark, as Key projects has it. */
const TONES: Record<SectionKey, SectionTone> = {
  bd_now: 'now',
  bd_next: 'next',
  bd_focus: 'focus',
  cr_now: 'now',
  cr_next: 'next',
}

export function SectionLine({ section, after }: { section: SectionKey; after?: string | null }) {
  return (
    <p
      data-slot="update-section"
      className="flex items-center gap-2 text-caption text-muted-foreground"
    >
      <SectionMark tone={TONES[section]} />
      <span className="min-w-0 text-pretty break-words">
        {SECTION_NAMES[section]}
        {after ? ` · ${after}` : null}
      </span>
    </p>
  )
}
