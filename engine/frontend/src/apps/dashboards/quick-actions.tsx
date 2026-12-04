/**
 * A report's quick actions (PLAN-V31 choice 29, T4-2), under its question: one main button and at
 * most two others, each a flow the website already has (`quick.ts`). A link opens its page; a draft
 * opens the Assistant's card, one at a time (`use-row-actions.ts`). Nothing is sent on its own.
 *
 * - **The main one is Navy,** unless the page has another main button just then (`mainOff`): the
 *   screen keeps one (DESIGN.md "Buttons").
 * - **No title on screen:** the buttons say what they do, and each says more in a tooltip. A
 *   screen reader hears the group's name, "Quick actions".
 * - **None, no row:** a report with nothing to do quickly (the Overview) shows nothing here.
 */
import { NextStepButton } from '@/components/next-step/button'
import type { QuickAction } from './quick'
import { QUICK_ACTIONS } from './words'

export interface QuickActionsProps {
  actions: readonly QuickAction[]
  /** The page has another main button just then (a picked step's "Draft all"). */
  mainOff?: boolean
  /** A quick action that drafts was clicked. */
  onDraft: (action: QuickAction) => void
}

export function QuickActions({ actions, mainOff = false, onDraft }: QuickActionsProps) {
  if (actions.length === 0) return null
  return (
    <div
      role="group"
      aria-label={QUICK_ACTIONS}
      data-slot="quick-actions"
      className="flex flex-wrap items-center gap-2"
    >
      {actions.map((action) => (
        <NextStepButton
          key={action.key}
          action={action.button}
          main={action.main && !mainOff}
          size="default"
          onClick={() => {
            onDraft(action)
          }}
        />
      ))}
    </div>
  )
}
