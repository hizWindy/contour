/**
 * Access on Admin's People list (20 Dec 2026, Al-khair's ask, waiting for his look): a short count,
 * like "5 of 23 ticks", and an eye button, "View access", that opens the ticks one project a row:
 * a tick that is on has a check, one that is off a dash, and a project with none on says "Off". A
 * pop-up in the middle on a tablet and a laptop, a sheet from the bottom on a phone (DESIGN.md
 * "Sheets from the bottom").
 *
 * "Change access" closes it and opens the person's Edit, where the ticks are. It waits until the
 * focus is back on the eye button, so the two panels never fight over the focus.
 */
import { Check, Eye, Minus } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { Person } from '@/api/hooks'
import { FEATURE_GROUPS } from '@/auth/can'
import { BottomSheet } from '@/components/bottom-sheet'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { accessLine, accessShort, personFeatures } from './people-rules'
import { RowTip, TOOL_SIZE, VIEW_ACCESS_TIP } from './people-tools'

// --- Words ----------------------------------------------------------------------------------------

export const CHANGE_ACCESS = 'Change access'
/** A project with no tick on. */
export const OFF = 'Off'
/** A project's one tick that has the project's own name, like Research. */
export const ON = 'On'

function accessTitle(name: string): string {
  return `${name}'s access`
}

function viewAccessLabel(name: string): string {
  return `View ${name}'s access`
}

// --- The list -------------------------------------------------------------------------------------

/** One tick: a check when it is on, a dash when it is off, and the same in words for a reader. */
function Tick({ on, children }: { on: boolean; children: ReactNode }) {
  const Icon = on ? Check : Minus
  return (
    <li
      data-on={on ? 'true' : 'false'}
      className={cn('flex items-start gap-1.5', on ? 'text-foreground' : 'text-muted-foreground')}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>
        {children}
        <span className="sr-only">{on ? ', on' : ', off'}</span>
      </span>
    </li>
  )
}

/** Each project in the menu's order, with its ticks. */
function AccessList({ person }: { person: Person }) {
  const enabled = new Set<string>(personFeatures(person))
  return (
    <ul data-slot="access-list" className="flex flex-col divide-y text-ui">
      {FEATURE_GROUPS.map((group) => {
        const anyOn = group.features.some((item) => enabled.has(item.key))
        const lone = group.features.length === 1 && group.features[0]?.label === group.label
        return (
          <li
            key={group.id}
            data-group={group.id}
            className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4"
          >
            <span className="font-semibold text-foreground">{group.label}</span>
            {!anyOn ? (
              <span className="text-muted-foreground">{OFF}</span>
            ) : (
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {group.features.map((item) => (
                  <Tick key={item.key} on={enabled.has(item.key)}>
                    {lone ? ON : item.label}
                  </Tick>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// --- The cell -------------------------------------------------------------------------------------

/**
 * The short count and "View access": the Access column on a tablet and a laptop, and the line
 * under the role in a phone's row (`className` places it).
 */
export function AccessCell({
  person,
  self,
  className,
}: {
  person: Person
  self: boolean
  className?: string
}) {
  const phone = useMediaQuery(PHONE)
  const [open, setOpen] = useState(false)
  const eye = useRef<HTMLButtonElement>(null)
  // "Change access" was pressed: Edit opens once the focus is back on the eye button.
  const toEdit = useRef(false)
  const title = accessTitle(person.name)
  const line = accessLine(person, self)

  const changeAccess = (): void => {
    toEdit.current = true
    setOpen(false)
  }
  const onEyeFocus = (): void => {
    if (!toEdit.current) return
    toEdit.current = false
    document.querySelector<HTMLElement>(`[data-edit-person="${person.id}"]`)?.click()
  }

  const eyeButton = (
    <Button
      ref={eye}
      type="button"
      variant="ghost"
      size={TOOL_SIZE}
      aria-label={viewAccessLabel(person.name)}
      onFocus={onEyeFocus}
      onClick={phone ? () => setOpen(true) : undefined}
    >
      <Eye aria-hidden="true" />
    </Button>
  )
  const change = (
    <Button type="button" variant="outline" onClick={changeAccess}>
      {CHANGE_ACCESS}
    </Button>
  )

  return (
    <span className={cn('flex items-center gap-1', className)}>
      <span data-slot="access-short" className="text-ui text-foreground">
        {accessShort(person)}
      </span>
      {phone ? (
        <>
          <RowTip tip={VIEW_ACCESS_TIP}>{eyeButton}</RowTip>
          <BottomSheet
            open={open}
            onOpenChange={setOpen}
            title={title}
            description={line}
            returnFocus={() => eye.current}
          >
            <div className="flex flex-col gap-4 pt-1 pb-2" data-slot="access-view">
              <AccessList person={person} />
              {change}
            </div>
          </BottomSheet>
        </>
      ) : (
        <Dialog open={open} onOpenChange={setOpen}>
          <RowTip tip={VIEW_ACCESS_TIP}>
            <DialogTrigger asChild>{eyeButton}</DialogTrigger>
          </RowTip>
          <DialogContent
            data-slot="access-view"
            className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto sm:max-w-lg"
          >
            <DialogHeader className="pr-8">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{line}</DialogDescription>
            </DialogHeader>
            <AccessList person={person} />
            <DialogFooter>{change}</DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </span>
  )
}
