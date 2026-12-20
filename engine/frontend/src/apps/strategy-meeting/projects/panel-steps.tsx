/**
 * Previous and Next at the top of a project's panel (PLAN-V40 choice 42): they step through the
 * projects in the order the list shows them, its filters included, with "2 of 14" beside them.
 *
 * - Each is an icon button, with its name as a tooltip and for a screen reader.
 * - At the first and the last project its button is off. It stays in the Tab order (`aria-disabled`),
 *   so the focus isn't lost when a step lands on an end.
 * - The pointer or the focus on a button starts the read of the project it leads to, so the step
 *   itself shows it at once.
 * - Key projects only: on Actions, Status updates and Minutes the panel has no list to follow.
 */
import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ProjectPlace } from './model'
import { NEXT_PROJECT, placeWords, PREVIOUS_PROJECT, STEP_THROUGH } from './panel-words'

export interface PanelSteps extends ProjectPlace {
  onStep: (id: string) => void
  /** The pointer or the focus is on a step: its project can start to load. */
  onNear?: (id: string) => void
}

function Step({
  label,
  icon: Icon,
  to,
  steps,
}: {
  label: string
  icon: LucideIcon
  to: string | null
  steps: PanelSteps
}) {
  const near = (): void => {
    if (to) steps.onNear?.(to)
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label={label}
          aria-disabled={to === null || undefined}
          className="aria-disabled:opacity-50"
          onClick={() => {
            if (to) steps.onStep(to)
          }}
          onPointerEnter={near}
          onFocus={near}
        >
          <Icon aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function Steps({ steps }: { steps: PanelSteps }) {
  return (
    <div
      role="group"
      aria-label={STEP_THROUGH}
      data-slot="panel-steps"
      className="flex items-center gap-2"
    >
      <Step label={PREVIOUS_PROJECT} icon={ChevronLeft} to={steps.previous} steps={steps} />
      <Step label={NEXT_PROJECT} icon={ChevronRight} to={steps.next} steps={steps} />
      <span
        aria-live="polite"
        data-slot="panel-place"
        className="text-caption text-muted-foreground tabular-nums"
      >
        {placeWords(steps.at, steps.of)}
      </span>
    </div>
  )
}
