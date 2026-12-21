/**
 * Status updates' three tiles (PLAN-V38 T3-3, the prototype's row), on the tab's faint glass
 * (`TileRow`):
 *
 * 1. **The meeting:** "Strategy meeting tomorrow, 9:00 am", "11 of 18 projects ready", a quiet bar,
 *    and what ready means.
 * 2. **Who hasn't started:** one person by name, with "Remind Jo"; several, with "See the team".
 * 3. **Yours, already up to date,** each with why: only for someone who owns a key project.
 */
import { pluralise } from '@/lib/format'
import type { StrategyUpdates } from '@/api/hooks/strategy-updates'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { ICONS, QuickTile, TileRow } from '../kit'
import { ProjectName } from '../projects/panel-host'
import { UPDATE_ICONS } from './icons'
import { RemindButton } from './remind'
import {
  EVERYONE_STARTED,
  meetingTileTitle,
  NOBODY,
  NONE_YET,
  NOT_STARTED,
  notStartedLine,
  notStartedPeople,
  projectsReady,
  remindName,
  SEE_THE_TEAM,
  UP_TO_DATE_LATER,
  upToDateWhy,
  YOURS_UP_TO_DATE,
} from './words'

function MeetingTile({ page, today }: { page: StrategyUpdates; today: string }) {
  const { projects, ready } = page.tiles
  const share = projects > 0 ? Math.round((Math.min(ready, projects) / projects) * 100) : 0
  return (
    <QuickTile
      name="meeting"
      title={meetingTileTitle(page, today)}
      figure={projectsReady(ready, projects)}
      icon={ICONS.startMeeting}
    >
      <div className="flex flex-col gap-3 px-4 pb-4 sm:px-6">
        {projects > 0 ? <Progress aria-hidden="true" value={share} className="h-1.5" /> : null}
        <p className="text-caption text-pretty text-muted-foreground">{page.ready_words}</p>
      </div>
    </QuickTile>
  )
}

function NotStartedTile({
  page,
  canRemind,
  onSeeTeam,
}: {
  page: StrategyUpdates
  canRemind: boolean
  onSeeTeam: () => void
}) {
  const people = page.tiles.not_started
  const one = people.length === 1 ? people[0] : undefined
  if (people.length === 0) {
    return (
      <QuickTile
        name="not-started"
        title={NOT_STARTED}
        figure={NOBODY}
        icon={UPDATE_ICONS.notStarted}
        line={EVERYONE_STARTED}
      />
    )
  }
  if (one) {
    return (
      <QuickTile
        name="not-started"
        title={NOT_STARTED}
        figure={one.person.name}
        icon={UPDATE_ICONS.notStarted}
        line={notStartedLine(one.total, one.drafted)}
        action={
          canRemind || one.reminded_today ? (
            <RemindButton
              person={one.person}
              reminded={one.reminded_today}
              words={remindName(one.person.name)}
            />
          ) : null
        }
      />
    )
  }
  return (
    <QuickTile
      name="not-started"
      title={NOT_STARTED}
      figure={pluralise(people.length, 'person', 'people')}
      icon={UPDATE_ICONS.notStarted}
      line={notStartedPeople(
        people.map((item) => item.person.name),
        people.reduce((sum, item) => sum + item.total, 0),
      )}
      action={
        <Button type="button" variant="outline" size="sm" onClick={onSeeTeam}>
          {SEE_THE_TEAM}
        </Button>
      }
    />
  )
}

function UpToDateTile({ page, today }: { page: StrategyUpdates; today: string }) {
  const items = page.tiles.mine_up_to_date
  if (items.length === 0) {
    return (
      <QuickTile
        name="up-to-date"
        title={YOURS_UP_TO_DATE}
        figure={NONE_YET}
        icon={UPDATE_ICONS.ready}
        line={UP_TO_DATE_LATER}
      />
    )
  }
  return (
    <QuickTile
      name="up-to-date"
      title={YOURS_UP_TO_DATE}
      figure={pluralise(items.length, 'project')}
      icon={UPDATE_ICONS.ready}
    >
      <ul className="flex flex-col gap-2 px-4 pb-4 sm:px-6">
        {items.map((item) => (
          <li key={item.project_id} className="flex min-w-0 items-start gap-2 text-caption">
            <UPDATE_ICONS.saved
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0 text-pass-ink"
            />
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold break-words text-foreground">
                <ProjectName
                  id={item.project_id}
                  name={item.company_name ?? item.deal_name}
                  look="title"
                />
              </span>
              <span className="text-pretty text-muted-foreground">
                {upToDateWhy(item.reason, item.saved_at, today)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </QuickTile>
  )
}

export function UpdateTiles({
  page,
  today,
  mine,
  onSeeTeam,
}: {
  page: StrategyUpdates
  today: string
  /** The person owns key projects: their up-to-date tile shows. */
  mine: boolean
  onSeeTeam: () => void
}) {
  return (
    <TileRow>
      <MeetingTile page={page} today={today} />
      <NotStartedTile page={page} canRemind={page.can_save} onSeeTeam={onSeeTeam} />
      {mine ? <UpToDateTile page={page} today={today} /> : null}
    </TileRow>
  )
}
