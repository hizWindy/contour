/**
 * The Meetings tab of a project's panel (PLAN-V40 choice 41): each meeting that had a note, an
 * action or a change for this project, the newest first. For each: the day, what was said about
 * it, the actions agreed and the changes agreed.
 *
 * - **The newest 5 show, then "Show all"** reads them all (100 at most, the server's own most).
 *   The ones shown stay while the rest come, and the focus moves to the first new meeting.
 * - **An agreed action** shows as it stands now: who, by when, and "Done", "Late" or "Closed".
 * - **An agreed change** shows its values as the meeting's card did, and where it is kept.
 * - **Read only:** nothing here changes anything, so a Viewer sees the same.
 * - **Every state:** a still skeleton after 200ms, no meeting yet, and a failed read with Try again.
 *
 * Its read is its own (`useProjectMeetings`), asked for when the tab opens. From Contour HQ's own
 * tables: no AI request and no HubSpot request.
 */
import { useEffect, useRef, useState } from 'react'
import { useProjectMeetings, type StrategyProjectMeeting } from '@/api/hooks/strategy-projects'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatShortDate } from '@/lib/format'
import { ICONS, MARK_ICONS } from '../kit'
import {
  ACTIONS_AGREED,
  AGREED_WHERE,
  agreedActionMeta,
  agreedChangeWords,
  CHANGES_AGREED,
  LOADING_THE_REST,
  MEETINGS_FAILED,
  MEETINGS_LOADING,
  newestMeetings,
  NO_MEETINGS_YET,
  NOTHING_SAID,
  ON_NOW,
  PROJECT_MEETINGS,
  showAllWords,
  WHAT_WAS_SAID,
} from './panel-words'

/** How many show first. */
export const FIRST_MEETINGS = 5
/** "Show all" asks for the server's most in one read. */
const ALL_MEETINGS = 100

/** A small heading inside a meeting: "Actions agreed". */
function Heading({ children }: { children: string }) {
  return <h4 className="text-caption font-semibold text-muted-foreground">{children}</h4>
}

function Meeting({ meeting, today }: { meeting: StrategyProjectMeeting; today: string }) {
  return (
    <li
      data-slot="project-meeting"
      data-meeting={meeting.meeting_id}
      tabIndex={-1}
      className="flex flex-col gap-3 rounded-sm py-4 outline-none first:pt-0 last:pb-0 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-ui font-semibold text-foreground">
          {formatShortDate(meeting.meeting_on, today)}
        </h3>
        {meeting.state === 'open' ? (
          <Badge variant="review">
            <MARK_ICONS.live aria-hidden="true" />
            {ON_NOW}
          </Badge>
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        <Heading>{WHAT_WAS_SAID}</Heading>
        {meeting.notes.length === 0 ? (
          <p className="text-ui text-muted-foreground">{NOTHING_SAID}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {meeting.notes.map((note) => (
              <li key={note.id} className="flex flex-col gap-0.5">
                <p className="text-ui text-pretty break-words whitespace-pre-line">{note.body}</p>
                {note.author ? (
                  <p className="text-caption text-muted-foreground">{note.author.name}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {meeting.actions.length > 0 ? (
        <div className="flex flex-col gap-1">
          <Heading>{ACTIONS_AGREED}</Heading>
          <ul className="flex flex-col gap-2">
            {meeting.actions.map((action) => (
              <li key={action.id} className="flex flex-col gap-0.5">
                <p className="text-ui text-pretty break-words">{action.what}</p>
                <p className="text-caption text-muted-foreground">
                  {agreedActionMeta(
                    action.owner?.name ?? null,
                    action.due_on,
                    action.status,
                    action.late,
                    today,
                  )}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {meeting.changes.length > 0 ? (
        <div className="flex flex-col gap-1">
          <Heading>{CHANGES_AGREED}</Heading>
          <ul className="flex flex-col gap-2">
            {meeting.changes.map((change) => (
              <li key={change.id} className="flex flex-col gap-0.5">
                <p className="text-ui text-pretty break-words">{agreedChangeWords(change)}</p>
                <p className="text-caption text-muted-foreground">{AGREED_WHERE[change.where]}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  )
}

export function MeetingsTab({ projectId }: { projectId: string }) {
  const [all, setAll] = useState(false)
  const read = useProjectMeetings(projectId, all ? ALL_MEETINGS : FIRST_MEETINGS)
  const list = useRef<HTMLOListElement>(null)
  // "Show all" was pressed with this many showing: the focus goes to the first new meeting.
  const focusFrom = useRef<number | null>(null)
  const data = read.data
  const shown = data?.items.length ?? 0

  useEffect(() => {
    const from = focusFrom.current
    if (from === null || shown <= from) return
    focusFrom.current = null
    const next = list.current?.querySelectorAll<HTMLElement>('[data-slot="project-meeting"]')[from]
    next?.focus()
  }, [shown])

  if (read.error && !data) {
    return (
      <div className="pt-2">
        <ErrorState
          error={read.error}
          context={MEETINGS_FAILED}
          onRetry={() => void read.refetch()}
        />
      </div>
    )
  }
  if (!data) {
    return (
      <div className="pt-2">
        <Pending label={MEETINGS_LOADING}>
          <SkeletonLines count={5} />
        </Pending>
      </div>
    )
  }
  if (data.items.length === 0) {
    return (
      <div className="pt-2">
        <EmptyState icon={ICONS.startMeeting} title={NO_MEETINGS_YET} headingLevel={3} />
      </div>
    )
  }

  const more = data.total > data.items.length
  const loadingRest = all && read.isPlaceholderData
  return (
    <div data-slot="project-meetings" className="flex min-w-0 flex-col gap-3 pt-2">
      <ol ref={list} aria-label={PROJECT_MEETINGS} className="flex flex-col divide-y">
        {data.items.map((meeting) => (
          <Meeting key={meeting.meeting_id} meeting={meeting} today={data.today} />
        ))}
      </ol>
      {more ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-caption text-muted-foreground tabular-nums">
            {newestMeetings(data.items.length, data.total)}
          </p>
          {all && !loadingRest ? null : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-disabled={loadingRest || undefined}
              onClick={() => {
                if (loadingRest) return
                focusFrom.current = data.items.length
                setAll(true)
              }}
            >
              {loadingRest ? LOADING_THE_REST : showAllWords(data.total)}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}
