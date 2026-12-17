/**
 * The meeting screen's two questions (PLAN-V38 choice 24): Esc asks before leaving, and End
 * meeting asks before the minutes are written. Leaving keeps the meeting open; ending can't be
 * undone, and it waits while notes are still in this browser, since ending first would lose them.
 */
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  END_LINE,
  END_MEETING,
  END_TITLE,
  KEEP_GOING,
  LEAVE,
  LEAVE_LINE,
  LEAVE_TITLE,
  STAY,
} from './words'

export function LeaveDialog({
  open,
  onOpenChange,
  onLeave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onLeave: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{LEAVE_TITLE}</AlertDialogTitle>
          <AlertDialogDescription>{LEAVE_LINE}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{STAY}</AlertDialogCancel>
          <AlertDialogAction onClick={onLeave}>{LEAVE}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function EndDialog({
  open,
  onOpenChange,
  blocked,
  onEnd,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Why it can't end yet, like notes still to send. */
  blocked: string | null
  onEnd: () => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{END_TITLE}</AlertDialogTitle>
          <AlertDialogDescription>{END_LINE}</AlertDialogDescription>
        </AlertDialogHeader>
        {blocked ? <p className="text-ui text-pretty text-muted-foreground">{blocked}</p> : null}
        <AlertDialogFooter>
          <AlertDialogCancel>{KEEP_GOING}</AlertDialogCancel>
          <AlertDialogAction disabled={blocked !== null} onClick={onEnd}>
            {END_MEETING}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
