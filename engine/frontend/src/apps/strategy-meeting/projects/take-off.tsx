/**
 * "Take it off the list", beside Edit at the top of a project's panel (PLAN-V40 choice 39). It was
 * inside Edit before: now it is in view.
 *
 * - **Who:** the Run tick, never a Viewer. A rep takes their own off in Status updates.
 * - **At once, with Undo:** the panel closes as the project goes, and the message has Undo, which
 *   puts the same row back (`POST /projects/{id}/restore`, with the version the take off gave):
 *   its rating, its strategy date, who added it and when, its updates, its actions and its
 *   history. One already back on the list counts as done. Someone else's change since (409
 *   `project_changed`) or a full list (409 `list_full`) says so in the server's words.
 * - **Someone else's change first** (409 `project_changed`) takes nothing off: the panel says so
 *   and reads the project again.
 * - **Once:** a second click or a second Enter while it is on its way does nothing.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import {
  restoreProject,
  useTakeOffProject,
  type StrategyProject,
} from '@/api/hooks/strategy-projects'
import { useClosePanel } from '@/components/panel-frame/close'
import { Button } from '@/components/ui/button'
import { toastProblem } from '@/lib/problems'
import { backWords, TAKE_OFF, takenOffWords, takeOffLabel, TAKING_OFF, UNDO } from './panel-words'

export interface TakeOffButtonProps {
  project: StrategyProject
  /** Someone else changed it first: the panel says so and reads it again. */
  onConflict: () => void
  /** It is off the list, just before the panel closes: the page moves the focus on from its row. */
  onTakenOff: () => void
}

export function TakeOffButton({ project, onConflict, onTakenOff }: TakeOffButtonProps) {
  const takeOff = useTakeOffProject()
  const client = useQueryClient()
  const close = useClosePanel()
  // Set at the press, before the screen is drawn again: a double click sends one request.
  const sent = useRef(false)
  const company = project.company_name ?? project.deal_name

  const takeItOff = (): void => {
    if (sent.current) return
    sent.current = true
    takeOff.mutate(
      { id: project.id, version: project.version },
      {
        onSuccess: (state) => {
          onTakenOff()
          close()
          let undone = false
          toast(takenOffWords(company), {
            action: {
              label: UNDO,
              // The panel has gone by now: the restore runs on its own, not as this button's.
              onClick: () => {
                if (undone) return
                undone = true
                restoreProject(client, { id: state.id, version: state.version }).then(() => {
                  toast(backWords(company))
                }, toastProblem)
              },
            },
          })
        },
        onError: (error) => {
          sent.current = false
          const failed = toApiProblem(error)
          if (failed.code === 'project_changed') {
            onConflict()
            return
          }
          toastProblem(error)
        },
      },
    )
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="text-muted-foreground hover:text-destructive"
      aria-label={takeOffLabel(company)}
      aria-disabled={takeOff.isPending || undefined}
      data-slot="take-off-button"
      onClick={takeItOff}
    >
      {takeOff.isPending ? TAKING_OFF : TAKE_OFF}
    </Button>
  )
}
