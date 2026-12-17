/**
 * The likely range beside this quarter's total (PLAN-V38 T6-6, AI task 10, choice 15): "Likely
 * A$17.2M to A$19.8M", then "Why?", as the prototype's This quarter tile has them.
 *
 * - **Code works out the range** from how often dates slipped between past meetings; AI only
 *   writes the lines under "Why?", ahead of time. The page reads both and asks nothing.
 * - **Nothing, and no gap,** while AI task 10 is off (`null`), before 12 meetings, or with no
 *   value this quarter (an end of the range is `null`). The tile then ends at its line.
 * - **"Why?" opens a note** from the shared popover, growing from the button, as the prototype's
 *   floating note: the server's lines (AI's when they passed the number check, else code's), the
 *   AI-made mark on AI's, and the projects most at risk, each a way into its panel. Esc closes it
 *   and the focus comes back to "Why?".
 */
import { useId, useRef, useState } from 'react'
import type { StrategyAtRisk, StrategyRealisticTotal } from '@/api/hooks/strategy-check'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ICONS } from '../kit'
import { likelyWords, OPEN, openWords, WHY, WHY_LABEL } from './check-words'

/** A project at risk as the list names it: its company, else the project. */
function nameOf(project: StrategyAtRisk): string {
  return project.company_name ?? project.deal_name
}

export interface LikelyRangeProps {
  total: StrategyRealisticTotal | null
  /** Opens a project's panel, from the projects most at risk. */
  onOpenProject?: (projectId: string) => void
}

export function LikelyRange({ total, onOpenProject }: LikelyRangeProps) {
  const [open, setOpen] = useState(false)
  const why = useRef<HTMLButtonElement>(null)
  const rangeId = useId()
  if (!total || total.low_cents === null || total.high_cents === null) return null
  const range = likelyWords(total.low_cents, total.high_cents)
  const lines = total.why.filter((line) => line.trim() !== '')
  const atRisk = onOpenProject ? total.at_risk : []

  const openProject = (id: string): void => {
    // "Why?" opened it, so the panel gives the focus back there as it closes.
    why.current?.focus()
    setOpen(false)
    onOpenProject?.(id)
  }

  return (
    <div
      data-slot="likely-range"
      className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-4 text-ui sm:px-6"
    >
      <span className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
        <ICONS.realisticTotal
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span id={rangeId} className="tabular-nums">
          {range}
        </span>
      </span>
      {lines.length > 0 ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              ref={why}
              type="button"
              aria-describedby={rangeId}
              className="inline-flex min-h-6 items-center rounded-sm font-semibold text-link underline-offset-4 hover:underline touch:min-h-11"
            >
              {WHY}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            aria-label={WHY_LABEL}
            data-slot="likely-why"
            className="w-80 max-w-[calc(100vw-2rem)] gap-3"
          >
            <div className="flex flex-col gap-2">
              {lines.map((line, index) => (
                // The server's lines, in its order: two may read the same, so each keeps its place.
                <p key={index} className="text-pretty text-foreground">
                  {line}
                </p>
              ))}
            </div>
            {total.ai_written ? <AiMadeMark use /> : null}
            {atRisk.length > 0 ? (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                <span>{OPEN}</span>
                {atRisk.map((project) => (
                  <button
                    key={project.project_id}
                    type="button"
                    aria-label={openWords(nameOf(project))}
                    className="inline-flex min-h-6 items-center rounded-sm font-semibold text-link underline-offset-4 hover:underline touch:min-h-11"
                    onClick={() => {
                      openProject(project.project_id)
                    }}
                  >
                    {nameOf(project)}
                  </button>
                ))}
              </p>
            ) : null}
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  )
}
