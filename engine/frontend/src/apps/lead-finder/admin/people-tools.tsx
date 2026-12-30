/**
 * A row's quick actions on Admin's People tab (20 Dec 2026, Al-khair's ask, waiting for his look):
 * each is an icon button with its name in a tooltip, so the whole row fits without a scroll to
 * the side. They sit in one order on every row: Activity and Password (see), Copy invite link and
 * Send an invite (invite), then Edit and Delete (change). A row without one of them keeps its
 * place empty (`ToolSlot`), so the same button is in the same column on every row. A slot no row
 * needs isn't drawn at all (`toolSlots`, in `people-tool-slots.ts`).
 *
 * Each button keeps its full name for a screen reader, like "Edit Jo Sample" (DESIGN.md "Icons":
 * an icon always has a label or a tooltip).
 */
import { History } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { Person } from '@/api/hooks'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// --- Words ----------------------------------------------------------------------------------------

export const ACTIVITY_TIP = 'Activity'
export const PASSWORD_TIP = 'Show password'
export const EDIT_TIP = 'Edit'
export const VIEW_ACCESS_TIP = 'View access'

/** A row's icon buttons: 32px with a mouse, 44px on touch (`icon-sm`). */
export const TOOL_SIZE = 'icon-sm'

// --- The parts --------------------------------------------------------------------------------------

/**
 * The tooltip around one of a row's icon buttons. The child is the button itself, or a trigger
 * with `asChild` around it (a popover's, a sheet's or a dialog's).
 */
export function RowTip({ tip, children }: { tip: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

/** The place of a button this row doesn't have, as wide as one. */
export function ToolSlot() {
  return <span aria-hidden="true" data-slot="tool-slot" className="size-8 shrink-0 touch:size-11" />
}

/** Activity: the person's own page, with what they did. */
export function ActivityTool({ person }: { person: Person }) {
  return (
    <RowTip tip={ACTIVITY_TIP}>
      <Button asChild variant="ghost" size={TOOL_SIZE}>
        <Link to={`/admin/people/${person.id}`} aria-label={`${person.name}'s activity`}>
          <History aria-hidden="true" />
        </Link>
      </Button>
    </RowTip>
  )
}
