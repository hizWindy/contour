/**
 * The confirm before a tile's button changes several actions at once (PLAN-V38 choice 29: "A
 * person always confirms a bulk button"; DESIGN.md "A real confirmation"). It names each action
 * with where it is from, and why: the newer action that replaces it ("Close both"), or AI's proof
 * that it looks done ("Mark 2 done"), with AI's mark. Its main button says the tile's own words.
 *
 * The names come from the view's lists the page has read (To do now and Later): an action the
 * lists don't hold (past the 200 a read gives) is still changed, and counted in the title.
 *
 * It rises 8px as it fades in, as the app's other confirms do. While it fades out, it keeps showing
 * what it asked, as the change takes those actions out of the lists at once. Confirmed, the focus
 * goes where the page says (the tabs), as the tile's button may go with the change; cancelled, back
 * to the button.
 */
import { useRef, useState } from 'react'
import { AiMadeMark } from '@/components/ai-working'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { ACTION_ICONS } from './icons'
import type { Action, ActionView } from './queries'
import { TaskLine } from './row'
import type { ManyAsk } from './tiles'
import {
  CANCEL,
  closeLine,
  closeTitle,
  LOOKS_DONE_LEAD,
  markLine,
  markTitle,
  TO_CLOSE,
  TO_MARK,
} from './words'

export interface ConfirmManyProps {
  ask: ManyAsk | null
  view: ActionView
  known: ReadonlyMap<string, Action>
  onCancel: () => void
  onConfirm: (ask: ManyAsk) => void
  /** Where the focus goes once confirmed. True when it went there. */
  focusAfter: () => boolean
}

/** The actions an ask names, from the lists the page has read, in its order. */
function listedOf(ask: ManyAsk, known: ReadonlyMap<string, Action>): readonly Action[] {
  return ask.ids
    .map((id) => known.get(id))
    .filter((action): action is Action => action !== undefined)
}

function sameActions(one: readonly Action[], other: readonly Action[]): boolean {
  return one.length === other.length && one.every((action, index) => action === other[index])
}

interface Shown {
  ask: ManyAsk
  listed: readonly Action[]
}

export function ConfirmMany({
  ask,
  view,
  known,
  onCancel,
  onConfirm,
  focusAfter,
}: ConfirmManyProps) {
  const confirmed = useRef(false)
  // While it fades out, it keeps showing the ask it had, with its actions as they were.
  const [shown, setShown] = useState<Shown | null>(null)
  const live = ask ? listedOf(ask, known) : null
  if (ask && live && (shown?.ask !== ask || !sameActions(shown.listed, live))) {
    setShown({ ask, listed: live })
  }
  const showing = ask ?? shown?.ask ?? null
  const listed = live ?? shown?.listed ?? []
  const count = showing?.ids.length ?? 0
  const closing = showing?.change === 'close'
  return (
    <AlertDialog
      open={ask !== null}
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    >
      <AlertDialogContent
        data-slot="confirm-many"
        className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] data-open:slide-in-from-bottom-2"
        onCloseAutoFocus={(event) => {
          if (confirmed.current && focusAfter()) event.preventDefault()
          confirmed.current = false
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{closing ? closeTitle(count) : markTitle(count)}</AlertDialogTitle>
          <AlertDialogDescription>
            {closing ? closeLine(count) : markLine(count)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul
          aria-label={closing ? TO_CLOSE : TO_MARK}
          // A long list scrolls inside the confirm, which a keyboard can reach.
          tabIndex={listed.length > 4 ? 0 : undefined}
          className="-mx-1 flex min-h-0 flex-col divide-y overflow-y-auto rounded-md px-1"
        >
          {listed.map((action) => (
            <li key={action.id} className="flex min-w-0 flex-col gap-1 py-3 first:pt-0 last:pb-0">
              <p className="font-semibold break-words text-foreground">{action.what}</p>
              <p className="text-caption break-words text-muted-foreground">
                {view === 'everyone' && action.owner
                  ? `${action.from_words} · ${action.owner.name}`
                  : action.from_words}
              </p>
              {closing && action.replaced_by ? (
                <p className="flex items-start gap-2 text-caption text-muted-foreground">
                  <ACTION_ICONS.replaced aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                  <span className="min-w-0 break-words">{action.replaced_by.words}</span>
                </p>
              ) : null}
              {!closing && action.looks_done ? (
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <p className="flex items-start gap-2 text-caption text-foreground">
                    <ACTION_ICONS.looksDone
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0"
                    />
                    <span className="min-w-0 break-words">
                      <span className="font-semibold">{LOOKS_DONE_LEAD}</span>{' '}
                      {action.looks_done.proof}
                    </span>
                  </p>
                  <AiMadeMark brief className="pl-5.5" />
                </div>
              ) : null}
              <TaskLine action={action} />
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>{CANCEL}</AlertDialogCancel>
          <Button
            type="button"
            onClick={() => {
              if (!ask) return
              confirmed.current = true
              onConfirm(ask)
            }}
          >
            {showing?.label}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
