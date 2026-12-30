/**
 * The team (PLAN-V38 T3-4's view, the prototype's "The team" tab): is everyone ready? One solid
 * list, a row for each person who owns a key project:
 *
 * - **Who:** their initials, their name ("(you)" on mine) and their role (BD rep, CR rep).
 * - **How ready:** "2 of 4 ready" with a quiet bar, a mark in words with its icon (Ready, In
 *   progress, Not started; mine says how many drafts wait), and when they last saved.
 * - **What to do:** Remind (then "Reminded"), or "Check yours" on my own row.
 * - **Their projects** fold under the row: each with its section and its colour mark (as Key
 *   projects shows it), its status and whether it is up to date.
 */
import { useId, useState } from 'react'
import {
  useTeamUpdates,
  type StrategyTeamProject,
  type StrategyTeamRow,
} from '@/api/hooks/strategy-updates'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonCard } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { initialsOf, readyWords } from '../kit/words'
import { ProjectName } from '../projects/panel-host'
import { UPDATE_ICONS } from './icons'
import { RemindButton } from './remind'
import { SectionLine } from './section-line'
import {
  CHECK_YOURS,
  foldWords,
  lastSaved,
  LOADING_TEAM,
  MARK_WORDS,
  myMark,
  NO_STATUS,
  NOBODY_ON_THE_TEAM,
  NOBODY_ON_THE_TEAM_LINE,
  REMIND_LINE,
  TEAM_FAILED,
  TEAM_LINE_AI,
  TEAM_LINE_CODE,
  teamProjectState,
  teamProjectWhen,
  THE_TEAM,
  YOU,
} from './words'

const MARKS = {
  ready: { icon: UPDATE_ICONS.ready, variant: 'pass' },
  in_progress: { icon: UPDATE_ICONS.inProgress, variant: 'default' },
  not_started: { icon: UPDATE_ICONS.notStarted, variant: 'outline' },
} as const

function Mark({ row }: { row: StrategyTeamRow }) {
  const { icon: Icon, variant } = MARKS[row.mark]
  return (
    <Badge variant={variant} data-slot="team-mark">
      <Icon aria-hidden="true" />
      {row.is_me ? myMark(row) : MARK_WORDS[row.mark]}
    </Badge>
  )
}

function Project({
  project,
  mine,
  today,
}: {
  project: StrategyTeamProject
  mine: boolean
  today: string
}) {
  const when = teamProjectWhen(project, today)
  const ready = project.state === 'up_to_date'
  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-3 sm:px-6 lg:pl-[4.5rem]">
      <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
        <p className="text-ui font-semibold break-words">
          <ProjectName
            id={project.project_id}
            name={project.company_name ?? project.deal_name}
            look="title"
          />
        </p>
        <SectionLine
          section={project.section}
          after={project.company_name ? project.deal_name : null}
        />
        <p className="text-ui text-pretty break-words">{project.status ?? NO_STATUS}</p>
      </div>
      <div className="flex flex-col items-start gap-1">
        <Badge variant={ready ? 'pass' : project.state === 'not_saved' ? 'destructive' : 'outline'}>
          {ready ? (
            <UPDATE_ICONS.saved aria-hidden="true" />
          ) : project.state === 'not_saved' ? (
            <UPDATE_ICONS.notSaved aria-hidden="true" />
          ) : (
            <UPDATE_ICONS.notStarted aria-hidden="true" />
          )}
          {teamProjectState(project, mine)}
        </Badge>
        {when ? <span className="text-caption text-muted-foreground">{when}</span> : null}
      </div>
    </li>
  )
}

function Row({
  row,
  today,
  onCheckYours,
}: {
  row: StrategyTeamRow
  today: string
  onCheckYours: () => void
}) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const share = row.total > 0 ? Math.round((Math.min(row.ready, row.total) / row.total) * 100) : 0
  const waiting = row.ready < row.total
  return (
    <li data-slot="team-row" data-person={row.person.id} className="flex flex-col">
      {/* On a laptop, four columns that line up from row to row: who, how many, the mark, buttons. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6 @3xl/team:grid @3xl/team:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-[1_1_13rem] items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-caption font-semibold text-secondary-foreground"
          >
            {initialsOf(row.person.name)}
          </span>
          <div className="flex min-w-0 flex-col">
            <p className="text-ui font-semibold break-words">
              {row.person.name}
              {row.is_me ? <span className="font-normal text-muted-foreground"> {YOU}</span> : null}
            </p>
            <p className="text-caption text-muted-foreground">{row.role}</p>
          </div>
        </div>
        <div className="flex w-full flex-col gap-1.5 sm:w-36">
          <p className="text-caption tabular-nums">{readyWords(row.ready, row.total)}</p>
          <Progress aria-hidden="true" value={share} className="h-1.5" />
        </div>
        <div className="flex min-w-0 flex-[1_1_10rem] flex-col items-start gap-1">
          <Mark row={row} />
          <span className="text-caption text-muted-foreground">
            {lastSaved(row.last_saved_at, today)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 @3xl/team:justify-end">
          {row.is_me ? (
            waiting ? (
              <Button type="button" variant="outline" size="sm" onClick={onCheckYours}>
                {CHECK_YOURS}
              </Button>
            ) : null
          ) : row.can_remind || row.reminded_today ? (
            <RemindButton person={row.person} reminded={row.reminded_today} />
          ) : null}
          {row.projects.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => {
                setOpen((before) => !before)
              }}
            >
              <UPDATE_ICONS.fold
                aria-hidden="true"
                className={cn('transition-transform duration-150', open && 'rotate-180')}
              />
              {foldWords(row, open)}
            </Button>
          ) : null}
        </div>
      </div>
      {open ? (
        <ul id={listId} className="flex flex-col divide-y border-t bg-muted/30">
          {row.projects.map((project) => (
            <Project key={project.project_id} project={project} mine={row.is_me} today={today} />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

export function TeamTab({
  aiOn,
  today,
  onCheckYours,
}: {
  aiOn: boolean
  today: string
  onCheckYours: () => void
}) {
  const team = useTeamUpdates()
  const headingId = useId()
  let body
  if (team.error) {
    body = (
      <ErrorState
        error={team.error}
        context={TEAM_FAILED}
        onRetry={() => {
          void team.refetch()
        }}
      />
    )
  } else if (!team.data) {
    body = (
      <Pending label={LOADING_TEAM}>
        <SkeletonCard lines={4} />
      </Pending>
    )
  } else if (team.data.rows.length === 0) {
    body = (
      <EmptyState
        title={NOBODY_ON_THE_TEAM}
        description={NOBODY_ON_THE_TEAM_LINE}
        headingLevel={3}
      />
    )
  } else {
    body = (
      <ul
        aria-labelledby={headingId}
        className="@container/team flex flex-col divide-y overflow-hidden rounded-lg border bg-card text-card-foreground"
      >
        {team.data.rows.map((row) => (
          <Row key={row.person.id} row={row} today={today} onCheckYours={onCheckYours} />
        ))}
      </ul>
    )
  }
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="sr-only">
          {THE_TEAM}
        </h2>
        <p className="text-ui text-pretty text-muted-foreground">
          {aiOn ? TEAM_LINE_AI : TEAM_LINE_CODE}
        </p>
        <p className="text-ui text-pretty text-muted-foreground">{REMIND_LINE}</p>
      </div>
      {body}
    </section>
  )
}
