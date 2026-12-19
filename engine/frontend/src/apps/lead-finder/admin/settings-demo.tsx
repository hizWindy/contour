/**
 * Settings → Demo (PLAN-V39 T3-1, choices 10 to 12): only on the demo site, and the Platform
 * admin's, like all of Admin. Live's settings have none of its switches, so live never draws it.
 *
 * - **Eight switches,** one for each project of the menu, in the menu's order, each with the
 *   project's name and "Show in the demo". A switch saves at once (no Save row): it stays where it
 *   is, dimmed and marked as busy, while its change is on its way, and the others wait with it. Off
 *   hides the project for everyone, the Platform admin too, and the menu and the pages follow at
 *   once, with no reload (`useShowProject`). A change the server refuses puts the switch back and
 *   says the server's words.
 * - **"Reset now"** asks first ("Reset the demo?"). While it runs the button says so and keeps the
 *   focus. Done, a line under it says when, and every page's data is read again. A reset that
 *   couldn't finish says the server's words, and the button works again.
 * - **"The demo resets every night at 3:00 am."** The time is the server's (`GET /demo`), never
 *   written here.
 */
import { CircleCheck, RotateCcw, TriangleAlert } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { DEMO_SWITCH, useDemoSite, useResetDemo, useShowProject } from '@/api/hooks/demo-site'
import type { SettingField } from '@/api/types'
import { DEMO_PROJECTS } from '@/auth/can'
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
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { toastProblem } from '@/lib/problems'
import {
  CANCEL,
  hiddenWords,
  noteOf,
  PROJECTS_LIST,
  RESET_NOW,
  RESET_SECTION,
  RESET_TITLE,
  RESET_WORDS,
  RESET_WORKING,
  resetDoneWords,
  resetFailedWords,
  resetsWords,
  RESETTING,
  SHOW_IN_DEMO,
  shownWords,
} from './settings-demo-words'

/** While a change is on its way the control waits, dimmed, and keeps the focus. */
const WAITS = 'aria-disabled:opacity-50'

/** The projects' switches among the settings, in the menu's order. */
function demoSwitches(fields: readonly SettingField[]): SettingField[] {
  return DEMO_PROJECTS.flatMap((project) => {
    const field = fields.find((one) => one.key === `${DEMO_SWITCH}${project.id}`)
    return field ? [field] : []
  })
}

function ProjectSwitches({ fields }: { fields: readonly SettingField[] }) {
  const id = useId()
  const show = useShowProject()
  // The switch that was pressed shows what was asked until the server has answered.
  const [asked, setAsked] = useState<{ setting: string; shown: boolean } | null>(null)
  return (
    <ul aria-label={PROJECTS_LIST} className="flex flex-col border-y">
      {demoSwitches(fields).map((field) => {
        const shown = asked?.setting === field.key ? asked.shown : field.value !== false
        const note = noteOf(field.description)
        return (
          <li key={field.key} className="border-b last:border-b-0">
            <label
              htmlFor={`${id}-${field.key}`}
              className="flex min-h-14 items-center justify-between gap-4 py-2 text-ui"
            >
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold">{field.label}</span>{' '}
                <span className="text-caption text-muted-foreground">
                  {SHOW_IN_DEMO}
                  {note ? `. ${note}` : null}
                </span>
              </span>
              <Switch
                id={`${id}-${field.key}`}
                className={WAITS}
                checked={shown}
                aria-disabled={show.isPending || undefined}
                onCheckedChange={(on) => {
                  if (show.isPending) return
                  setAsked({ setting: field.key, shown: on })
                  show.mutate(
                    { setting: field.key, shown: on },
                    {
                      onSuccess: () => {
                        toast(on ? shownWords(field.label) : hiddenWords(field.label))
                      },
                      // Not saved: the switch goes back, and the server's words say why.
                      onError: toastProblem,
                      onSettled: () => {
                        setAsked(null)
                      },
                    },
                  )
                }}
              />
            </label>
          </li>
        )
      })}
    </ul>
  )
}

function ResetNow() {
  const site = useDemoSite()
  const reset = useResetDemo()
  const [asking, setAsking] = useState(false)
  // The confirm has no trigger of its own, so it is told where the focus goes back to.
  const button = useRef<HTMLButtonElement>(null)
  const busy = reset.isPending
  const failed = reset.error ? resetFailedWords(reset.error) : null
  return (
    <section aria-label={RESET_SECTION} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          ref={button}
          type="button"
          variant="outline"
          className={WAITS}
          // Not `disabled`: a busy button keeps the focus, and a second press does nothing.
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) setAsking(true)
          }}
        >
          <RotateCcw aria-hidden="true" />
          {busy ? RESETTING : RESET_NOW}
        </Button>
        <p className="text-ui text-muted-foreground">{resetsWords(site.data)}</p>
      </div>
      {/* One line that says where the reset is: working, done, or nothing yet. */}
      <p role="status" className="flex items-start gap-2 text-ui empty:hidden">
        {busy ? RESET_WORKING : null}
        {!busy && reset.data ? (
          <>
            <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-pass" />
            <span>{resetDoneWords(reset.data.finished_at)}</span>
          </>
        ) : null}
      </p>
      {failed && !busy ? (
        <p role="alert" className="flex items-start gap-2 text-ui text-destructive-ink">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            <span className="font-semibold">{failed.title}.</span>
            {failed.detail ? ` ${failed.detail}` : null}
          </span>
        </p>
      ) : null}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent
          // After Escape, Cancel or the confirm, the focus is back on "Reset now": the busy
          // button keeps it while the reset runs, and after.
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            button.current?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{RESET_TITLE}</AlertDialogTitle>
            <AlertDialogDescription>{RESET_WORDS}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{CANCEL}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                reset.mutate(undefined)
              }}
            >
              <RotateCcw aria-hidden="true" />
              {RESET_NOW}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

/** The Demo group's pane: the projects' switches, then "Reset now". */
export function DemoSettings({ fields }: { fields: readonly SettingField[] }) {
  return (
    <div data-slot="settings-demo" className="flex flex-col gap-6">
      <ProjectSwitches fields={fields} />
      <ResetNow />
    </div>
  )
}
