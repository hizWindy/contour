/**
 * A project's section on the list, as Key projects shows it (PLAN-V38 choice 33): its colour mark,
 * then its title ("To handover/strategy this quarter"), and what follows it, like the deal's name
 * on the team's rows. The title beside the mark always says the section, so the mark is
 * decoration, and a screen reader skips it.
 */
import type { StrategyUpdate } from '@/api/hooks/strategy-updates'
import { SectionMark } from '../kit/section-mark'
import { SECTION_TONES } from '../kit/section-tones'
import { SECTION_NAMES } from './words'

type SectionKey = StrategyUpdate['section']

export function SectionLine({ section, after }: { section: SectionKey; after?: string | null }) {
  return (
    <p
      data-slot="update-section"
      className="flex items-center gap-2 text-caption text-muted-foreground"
    >
      <SectionMark tone={SECTION_TONES[section]} />
      <span className="min-w-0 text-pretty break-words">
        {SECTION_NAMES[section]}
        {after ? ` · ${after}` : null}
      </span>
    </p>
  )
}
