/**
 * A next step's button (PLAN-V31 T4-2): Reporting's "Do next" rows and quick actions, and the Deals
 * list's rows, draw each step the same way.
 *
 * - **A button that only opens a page is a link** (`href`): "Call now" opens call prep, and can
 *   open in a new tab. One that leaves Contour (HubSpot) opens in a new tab, and says so.
 * - **Quiet by default** (outline): the screen's one Navy button is the page's to choose (`main`).
 * - **Its name ends with its row** (`context`), for a screen reader that hears many "Call now"s:
 *   "Call now, Northwind".
 * - **It can say what it does beyond its name** (`note`), as Meetings' "Draft it" does: a tooltip
 *   for the pointer, and words a screen reader hears after its name.
 */
import {
  AlarmClockPlus,
  ArrowRight,
  ExternalLink,
  Handshake,
  PenLine,
  Phone,
  type LucideIcon,
} from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { NextStepAction, NextStepKind } from './steps'

const KIND_ICONS: Readonly<Record<NextStepKind, LucideIcon>> = {
  draft: PenLine,
  call: Phone,
  open: ArrowRight,
  deal: Handshake,
  remind: AlarmClockPlus,
}

/** Said after a link that opens HubSpot, for a screen reader. */
const NEW_TAB = 'opens in a new tab'

export interface NextStepButtonProps {
  action: NextStepAction
  /** Said after its name, for a screen reader: the row's name, "Northwind". */
  context?: string | null
  /** The screen's one main (Navy) button. */
  main?: boolean
  /** Small on a row (the default); the usual size for a quick action. */
  size?: 'sm' | 'default'
  /** A click on a button that isn't a link. */
  onClick?: () => void
}

export function NextStepButton({
  action,
  context = null,
  main = false,
  size = 'sm',
  onClick,
}: NextStepButtonProps) {
  const noteId = useId()
  const Icon = action.kind ? KIND_ICONS[action.kind] : null
  const off = action.disabled === true || action.busy === true
  const note = action.note?.trim() || null
  const newTab = Boolean(action.href && action.external)
  const said = [context, newTab ? NEW_TAB : null].filter(Boolean).join(', ')
  const words = (
    <>
      {Icon ? <Icon aria-hidden="true" /> : null}
      {action.label}
      {said ? <span className="sr-only">, {said}</span> : null}
      {newTab ? <ExternalLink aria-hidden="true" /> : null}
    </>
  )
  const variant = main ? 'default' : 'outline'
  const button =
    action.href && !off ? (
      <Button
        asChild
        variant={variant}
        size={size}
        className="touch:h-11"
        aria-describedby={note ? noteId : undefined}
        data-action={action.key}
      >
        {action.external ? (
          <a href={action.href} target="_blank" rel="noopener noreferrer nofollow">
            {words}
          </a>
        ) : (
          <Link to={action.href}>{words}</Link>
        )}
      </Button>
    ) : (
      <Button
        type="button"
        variant={variant}
        size={size}
        className="touch:h-11"
        disabled={off}
        aria-busy={action.busy === true || undefined}
        aria-describedby={note ? noteId : undefined}
        data-action={action.key}
        onClick={onClick}
      >
        {words}
      </Button>
    )
  if (note === null) return button
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent>{note}</TooltipContent>
      </Tooltip>
      {/* Beside the button, not in it: inside, it would be read as part of its name. */}
      <span id={noteId} className="sr-only">
        {note}
      </span>
    </>
  )
}
