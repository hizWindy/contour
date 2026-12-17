/**
 * "So far" (PLAN-V38 choice 24, the prototype's right column): the projects discussed, the
 * actions and HubSpot changes agreed, and this quarter's totals against the start. Its last line
 * is the server's: "Nothing goes to HubSpot until you check the minutes and send."
 *
 * The counts are this screen's, with the marks it sent and the server hasn't answered yet, so they
 * move the moment Next is pressed, offline too. The bar under "Projects discussed" repeats its
 * words, so a screen reader skips it.
 */
import { Progress } from '@/components/ui/progress'
import { dayWords, firstName } from '../kit/words'
import type { Meeting, MeetingItem } from './api'
import { nameOf } from './items'
import { shortAud } from './cents'
import {
  actionsWords,
  BD,
  CR,
  HUBSPOT_CHANGES,
  moreWords,
  NONE_YET,
  nothingToDiscussWords,
  ofWords,
  PROJECTS_DISCUSSED,
  THIS_QUARTER,
  wasWords,
} from './words'

/** The newest actions listed; the rest are counted. TBC. */
const NEWEST = 4

function Total({ label, now, start }: { label: string; now: number; start: number }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5">
      <dt>{label}</dt>
      <dd className="text-right font-semibold tabular-nums">{shortAud(now)}</dd>
      {now !== start ? (
        <dd className="col-span-2 text-right text-caption text-muted-foreground">
          {wasWords(shortAud(start))}
        </dd>
      ) : null}
    </div>
  )
}

export interface SoFarProps {
  meeting: Meeting
  /** The projects, with the marks this screen sent counted already. */
  items: readonly MeetingItem[]
  today: string
}

export function SoFar({ meeting, items, today }: SoFarProps) {
  const discussed = items.filter((item) => item.discussed).length
  const nothing = items.filter((item) => item.nothing_to_discuss).length
  const projects = items.length
  const actions = meeting.actions
  const newest = actions.slice(-NEWEST).reverse()
  const companies = new Map(items.map((item) => [item.project_id, nameOf(item)]))
  const { so_far: soFar } = meeting
  return (
    <div data-slot="meeting-so-far" className="flex flex-col gap-4 text-ui">
      <div className="flex flex-col gap-1.5">
        <dl className="flex items-baseline justify-between gap-3">
          <dt>{PROJECTS_DISCUSSED}</dt>
          <dd className="font-semibold tabular-nums">{ofWords(discussed, projects)}</dd>
        </dl>
        <Progress aria-hidden="true" value={projects > 0 ? (discussed / projects) * 100 : 0} />
        {nothing > 0 ? (
          <p className="text-caption text-muted-foreground">{nothingToDiscussWords(nothing)}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">{actionsWords(actions.length)}</h3>
        {newest.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {newest.map((action) => {
              const company = action.project_id ? companies.get(action.project_id) : undefined
              const meta = [
                company,
                action.owner ? firstName(action.owner.name) : null,
                dayWords(action.due_on, today),
              ].filter((part): part is string => Boolean(part))
              return (
                <li key={action.id} className="flex flex-col gap-0.5">
                  <span className="text-pretty">{action.what}</span>
                  <span className="text-caption text-muted-foreground">{meta.join(' · ')}</span>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-caption text-muted-foreground">{NONE_YET}</p>
        )}
        {actions.length > NEWEST ? (
          <p className="text-caption text-muted-foreground">{moreWords(actions.length - NEWEST)}</p>
        ) : null}
      </div>

      <dl className="flex items-baseline justify-between gap-3">
        <dt className="font-semibold">{HUBSPOT_CHANGES}</dt>
        <dd className="font-semibold tabular-nums">{String(meeting.changes.length)}</dd>
      </dl>

      <div className="flex flex-col gap-1.5 border-t pt-3">
        <h3 className="font-semibold">{THIS_QUARTER}</h3>
        <dl className="flex flex-col gap-1.5">
          <Total label={BD} now={soFar.bd_now_cents} start={soFar.bd_now_start_cents} />
          <Total label={CR} now={soFar.cr_now_cents} start={soFar.cr_now_start_cents} />
        </dl>
      </div>

      <p className="text-caption text-pretty text-muted-foreground">{soFar.hubspot_words}</p>
    </div>
  )
}
