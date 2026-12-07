/**
 * Edit person's line on the weekly report (PLAN-V35 T5-2, choice 33): "Gets a weekly report", a
 * sliding switch, on for everyone to start. A report is made only for someone who also has a
 * HubSpot user and the Call logs tick, and the line says so.
 *
 * - **Saved like the lines around it:** the switch saves on its own, at once, and a toast says
 *   what changed. It shows the new place straight away. A save that fails puts it back and says
 *   why in plain words.
 * - **Off** means no report is drafted for them, no reminder goes, and they aren't in Monday's
 *   email. Reports they already have stay.
 *
 * It sits right after "Live voice", among the lines that are about one person, and gets the person
 * being edited. Only the Platform admin sees this tab (the server refuses anyone else).
 */
import { useId, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useChangePerson, type Person } from '@/api/hooks'
import { Switch } from '@/components/ui/switch'
import { toastProblem } from '@/lib/problems'

export interface PersonLineProps {
  /** The person being edited. */
  person: Person
}

const GETS_REPORT = 'Gets a weekly report'
const GETS_REPORT_HINT = 'A report is made only with a HubSpot user and the Call logs tick too.'

function doneWords(name: string, on: boolean): string {
  return on ? `${name} gets a weekly report now.` : `No weekly report for ${name} from now.`
}

function Line({ person }: PersonLineProps) {
  const id = useId()
  const change = useChangePerson()
  // The server keeps it on unless it was switched off.
  const saved = person.weekly_report !== false
  // The place just asked for, shown at once, until the server's own answer says the same.
  const [asked, setAsked] = useState<boolean | null>(null)
  if (asked !== null && asked === saved && !change.isPending) setAsked(null)
  return (
    <label
      htmlFor={id}
      data-slot="weekly-report-line"
      className="flex items-center justify-between gap-3 text-ui"
    >
      <span className="flex flex-col">
        <span className="font-semibold">{GETS_REPORT}</span>
        <span className="text-caption text-muted-foreground">{GETS_REPORT_HINT}</span>
      </span>
      <Switch
        id={id}
        checked={asked ?? saved}
        disabled={change.isPending}
        onCheckedChange={(on) => {
          setAsked(on)
          change.mutate(
            { userId: person.id, patch: { weekly_report: on } },
            {
              onSuccess: () => {
                toast(doneWords(person.name, on))
              },
              onError: (error) => {
                // Not saved: the switch goes back to where the server has it.
                setAsked(null)
                toastProblem(error)
              },
            },
          )
        }}
      />
    </label>
  )
}

export function WeeklyReportLine({ person }: PersonLineProps): ReactNode {
  // One person's own switch: another person starts afresh.
  return <Line key={person.id} person={person} />
}
