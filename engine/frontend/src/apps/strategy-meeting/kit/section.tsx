/**
 * A section of the list (PLAN-V38 choice 16): its header, then its projects, folded or open.
 *
 * - **The header** is one button: the fold's chevron, the section's colour mark (a short bar,
 *   choice 33), its name, its count ("7 projects", or "2 of 7 shown" while a filter hides some) and
 *   its total, in A$ and table digits at the right. A screen reader hears all of it, then
 *   "expanded" or "collapsed".
 * - **The total stays at its top.** On a phone the header stays in sight under the top bar while
 *   its cards scroll, so the total never leaves the screen with its section.
 * - **It folds smoothly** (choice 36): the projects open on the `smooth` spring and close on
 *   `snappy` (`SmoothHeight`), and the chevron turns. A section of more than 50 projects simply
 *   opens and closes, and so does every section with reduced motion.
 * - **Its total rolls** when a filter changes it (choice 36, `RollingMoney`).
 *
 * Presentational: the page keeps whether it is open ("Focus follow-up projects" starts folded;
 * search, Mine and "Show only these" open every section again).
 */
import { m } from 'motion/react'
import { useId, type ReactNode } from 'react'
import { SmoothHeight } from '@/components/motion/smooth-height'
import { springs } from '@/components/motion/springs'
import { useStill, useTransition } from '@/components/motion/use-still'
import { MARK_ICONS } from './icons'
import { RollingMoney } from './rolling-money'
import { SectionMark, type SectionTone } from './section-mark'
import { projectsWords, shownOfWords } from './words'

/** Past this many projects a section opens and closes at once (DESIGN.md "Motion"). */
export const FOLD_MOTION_MAX = 50

export interface ProjectSectionProps {
  /** This quarter, next quarter, or Focus follow-up: its colour mark. */
  tone: SectionTone
  /** "To handover/strategy this quarter". */
  title: string
  /** How many projects it shows. */
  count: number
  /** Its whole count, while a filter shows fewer: the count reads "2 of 7 shown". */
  of?: number
  /** Their total value, a Decimal string in Australian dollars. */
  total: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Its heading's level: `h2` on Key projects, where the sections follow the tiles' own `h2`s. */
  heading?: 'h2' | 'h3'
  /** Its projects: a `ProjectList`, or the line that says none match. */
  children: ReactNode
}

export function ProjectSection({
  tone,
  title,
  count,
  of,
  total,
  open,
  onOpenChange,
  heading: Heading = 'h2',
  children,
}: ProjectSectionProps) {
  const bodyId = useId()
  const still = useStill()
  const turn = useTransition(springs.snappy)
  // A long section opens at once, with no fade, as a table of more than 50 rows must.
  const moves = !still && count <= FOLD_MOTION_MAX
  const body = open ? (
    <m.div
      key="body"
      id={bodyId}
      initial={moves ? { opacity: 0, y: -4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={springs.smooth}
    >
      {children}
    </m.div>
  ) : null
  return (
    <section
      aria-label={title}
      data-slot="project-section"
      data-tone={tone}
      className="flex flex-col gap-2"
    >
      <Heading className="max-sm:sticky max-sm:top-14 max-sm:z-10 max-sm:bg-background">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => {
            onOpenChange(!open)
          }}
          className="flex min-h-10 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted touch:min-h-11"
        >
          <m.span
            aria-hidden="true"
            className="flex shrink-0 text-muted-foreground"
            initial={false}
            animate={{ rotate: open ? 0 : -90 }}
            transition={turn}
          >
            <MARK_ICONS.fold className="size-4" />
          </m.span>
          <SectionMark tone={tone} />
          {/* One run of words, so the count follows the name's last line: a long name on a
              phone takes two lines, not three. */}
          <span className="min-w-0 flex-1 text-pretty">
            <span className="text-body font-semibold text-foreground">{title}</span>{' '}
            <span className="ml-2 text-caption whitespace-nowrap text-muted-foreground">
              {of === undefined ? projectsWords(count) : shownOfWords(count, of)}
            </span>
          </span>
          {/* A space, so a screen reader says "7 projects A$5.1M", not "projectsA$5.1M". */}{' '}
          <RollingMoney value={total} className="shrink-0 text-ui font-semibold text-foreground" />
        </button>
      </Heading>
      {moves ? <SmoothHeight>{body}</SmoothHeight> : body}
    </section>
  )
}
