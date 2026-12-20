/**
 * Admin, People: Delete and Restore (PLAN-V37 T2-3, choices 11 to 14).
 *
 * Delete sits on each row and at the bottom of Edit person, never on your own row or the Platform
 * admin's. One confirm says what happens, then a toast has Undo. A deleted person leaves the table
 * for a folded "Deleted (2)" list under it, with Restore. Add person's "Restore Jo instead" is in
 * `people.tsx`, with this file's words.
 *
 * The page holds the two calls (`useDeletes`, in `people-deletes.ts`), so a toast's Undo still
 * works once the row that asked is gone, and it moves the focus to where the person went.
 */
import { ChevronDown, RotateCcw, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Person } from '@/api/hooks'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  CANCEL,
  DELETE,
  DELETE_WORDS,
  DELETING,
  RESTORE,
  RESTORING,
  deleteTitle,
  deletedLine,
  deletedTitle,
} from './people-delete-words'
import { DELETED_TOGGLE, type Deletes } from './people-deletes'
import { RowTip, TOOL_SIZE } from './people-tools'

/**
 * Delete, then the one confirm (choice 12). The box stays open while the Delete goes, and closes
 * once it is done; a failed one says why in a toast and leaves the box open for Cancel.
 */
export function DeletePerson({
  person,
  deletes,
  inSheet = false,
}: {
  person: Person
  deletes: Deletes
  /** At the bottom of Edit person: the destructive ink, as Ops' Delete job. */
  inSheet?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // Once deleted, the row (and this box with it) leaves the table: the page moves the focus.
  const done = useRef(false)
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next)
      }}
    >
      {inSheet ? (
        <AlertDialogTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive-ink"
            aria-label={`${DELETE} ${person.name}`}
          >
            <Trash2 aria-hidden="true" />
            {DELETE}
          </Button>
        </AlertDialogTrigger>
      ) : (
        // In the row, one of its quick actions: an icon, with its name in a tooltip (20 Dec 2026).
        <RowTip tip={DELETE}>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size={TOOL_SIZE}
              aria-label={`${DELETE} ${person.name}`}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </AlertDialogTrigger>
        </RowTip>
      )}
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          if (done.current) event.preventDefault()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{deleteTitle(person.name)}</AlertDialogTitle>
          <AlertDialogDescription>{DELETE_WORDS}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel aria-disabled={busy || undefined}>{CANCEL}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            aria-disabled={busy || undefined}
            onClick={(event) => {
              event.preventDefault() // closes once the Delete is done
              if (busy) return
              setBusy(true)
              done.current = true
              deletes.remove(person).then(
                () => {
                  setOpen(false)
                },
                () => {
                  done.current = false
                  setBusy(false)
                },
              )
            }}
          >
            {busy ? DELETING : DELETE}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** A deleted person's line: their name, email, "Deleted 9 Dec by Al-khair" and Restore. */
function DeletedLine({ person, deletes }: { person: Person; deletes: Deletes }) {
  const [busy, setBusy] = useState(false)
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold text-foreground">{person.name}</span>
        <span className="truncate text-caption text-muted-foreground">{person.email}</span>
        <span className="text-caption text-muted-foreground">
          {deletedLine(person.deleted_at ?? '', person.deleted_by_name)}
        </span>
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={busy ? `Restoring ${person.name}.` : `${RESTORE} ${person.name}`}
        aria-disabled={busy || undefined}
        onClick={() => {
          if (busy) return
          setBusy(true)
          deletes.restore(person).catch(() => {
            setBusy(false)
          })
        }}
      >
        <RotateCcw aria-hidden="true" />
        {busy ? RESTORING : RESTORE}
      </Button>
    </li>
  )
}

/** "Deleted (2)", folded, under People's table (choice 13). Nothing while nobody is deleted. */
export function DeletedPeople({ people, deletes }: { people: Person[]; deletes: Deletes }) {
  if (people.length === 0) return null
  return (
    <Collapsible className="mt-4 border-t pt-2">
      <CollapsibleTrigger
        {...DELETED_TOGGLE}
        className="group flex w-fit items-center gap-2 rounded-md py-1 text-left text-ui font-semibold text-foreground touch:min-h-11"
      >
        {deletedTitle(people.length)}
        <ChevronDown
          aria-hidden="true"
          className="size-4 transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul aria-label="Deleted people" className="flex flex-col divide-y">
          {people.map((person) => (
            <DeletedLine key={person.id} person={person} deletes={deletes} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}
