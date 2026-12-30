/**
 * What AI found in the transcript (PLAN-V38 choice 28): what the live notes missed, and up to 4
 * recommendations, each with why, the words AI heard, who said them and when.
 *
 * - **Add to the minutes** puts an action or a change in What goes out, and anything else in the
 *   summary. **Put it first next week** puts the project on next week's Talk about these first.
 *   Each has Undo while nothing of it was sent; **Not now** leaves it, and Undo shows it again.
 *   Once the summary was emailed, a point for it has no Add and no Undo: it can't change now. A
 *   change the server refuses as too late says why, and the minutes are read again.
 * - **AI never guesses** who or which project: when it couldn't tell, "Who owns this?" and "Which
 *   project?" ask first, from the meeting's own team and projects.
 * - **The focus stays with the finding:** the button pressed goes, so the focus moves to the one
 *   in its place (Undo after an Add, Add after an Undo), not to the top of the page.
 * - **The card on the page:** before a transcript, an invite to upload one; while AI reads it,
 *   the app's AI-working piece; after, what it found. With AI off, it says so instead.
 */
import { CircleCheck, Info } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { ApiProblem } from '@/api/client'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { AiWorking } from '@/components/ai-working/ai-working'
import { RESULT_META } from '@/components/badge-meta'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { melbourneDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ICONS } from '../kit/icons'
import { dayWords } from '../kit/words'
import { ProjectName } from '../projects/panel-host'
import { WAITS } from '../kit/busy'
import {
  useFindingMove,
  useMeeting,
  type Finding,
  type FindingAdd,
  type FindingMove,
  type Meeting,
  type Minutes,
} from './queries'
import {
  AI_OFF_RECOMMENDS,
  AI_RECOMMENDS,
  foundWords,
  fromTranscript,
  INVITE_LINE,
  INVITE_TITLE,
  MISSED,
  NOT_NOW,
  NOTHING_FOUND,
  PICK,
  POINT_TOO_LATE,
  READ_TIME,
  saidWords,
  UNDO,
  UPLOAD,
  WHICH_PROJECT,
  WHO_OWNS_IT,
} from './words'

/** "Not now" as the app shows it everywhere (`components/badge-meta.ts`). */
const NOT_NOW_MARK = RESULT_META.drop

/** The server's refusal of a change to the summary once it was emailed. */
const SUMMARY_SENT = 'minutes_summary_sent'

/**
 * A busy button keeps the focus (DESIGN.md "A busy button keeps the focus"): while a move is on
 * its way its buttons are dimmed and marked off with `aria-disabled`, never `disabled`, and a
 * second press sends nothing. Add stays `disabled` only until its pickers are chosen.
 */

/** A point for the summary (anything that isn't an action, a change or Put it first next week). */
function isSummaryPoint(finding: Finding): boolean {
  return finding.kind === 'recommend' && finding.recommend_kind === 'other'
}

/** The kinds that need a project: an action, a change, and Put it first next week. */
function needsProject(finding: Finding): boolean {
  if (finding.project_id !== null) return false
  return finding.kind === 'missed' || finding.recommend_kind !== 'other'
}

/** The finding's facts in one line: its project, who and by when, or the change. */
function factsOf(finding: Finding, today: string): string {
  const parts = [
    finding.deal_name,
    finding.owner?.name ?? null,
    finding.due_on ? `by ${dayWords(finding.due_on, today)}` : null,
    finding.field_label && finding.to_value ? `${finding.field_label}: ${finding.to_value}` : null,
  ].filter((part): part is string => Boolean(part))
  return parts.join(' · ')
}

export function FindingItem({
  finding,
  minutes,
  canSend,
}: {
  finding: Finding
  minutes: Minutes
  canSend: boolean
}) {
  const projectId = useId()
  const ownerId = useId()
  const move = useFindingMove(minutes.id)
  const askProject = canSend && finding.state === 'new' && needsProject(finding)
  const askOwner = canSend && finding.state === 'new' && finding.ask_owner
  const meeting = useMeeting(minutes.id, askProject || askOwner)
  const [project, setProject] = useState<string | null>(null)
  const [owner, setOwner] = useState<string | null>(null)
  const ready = (!askProject || project !== null) && (!askOwner || owner !== null)
  const problem: ApiProblem | null = move.error
  // Once the summary was emailed, a point for it can't join it or leave it (the server's 409).
  const tooLate = isSummaryPoint(finding) && minutes.summary_sent_at !== null
  const facts = factsOf(finding, melbourneDate())
  const said = saidWords(finding.said_by, finding.said_at_words)
  const item = useRef<HTMLLIElement>(null)
  const buttons = useRef<HTMLDivElement>(null)
  /** A button of this finding was pressed: once its state changes, the focus goes to the new one. */
  const pressed = useRef(false)
  /** Add or Undo was refused, the summary was emailed: once read again, that button is gone. */
  const refused = useRef(false)
  /** A move is on its way: a second press sends nothing. */
  const going = useRef(false)

  useEffect(() => {
    if (!pressed.current) return
    pressed.current = false
    buttons.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
  }, [finding.state])

  // The pressed button went: the focus goes to the finding's next one, else to the finding.
  useEffect(() => {
    if (!refused.current || !tooLate) return
    refused.current = false
    const next = buttons.current?.querySelector<HTMLButtonElement>('button:enabled')
    ;(next ?? item.current)?.focus()
  }, [tooLate])

  const press = (asked: FindingMove): void => {
    if (going.current) return
    going.current = true
    pressed.current = true
    move.mutate(asked, {
      onError: (problem) => {
        pressed.current = false
        refused.current = problem.code === SUMMARY_SENT
      },
      onSettled: () => {
        going.current = false
      },
    })
  }

  const add = (): void => {
    const body: FindingAdd = {}
    if (project) body.project_id = project
    if (owner) body.owner_id = owner
    press({ finding: finding.id, move: 'add', body })
  }

  return (
    <li
      ref={item}
      data-finding={finding.id}
      data-state={finding.state}
      // It takes the focus only when its pressed button went, never by Tab.
      tabIndex={-1}
      className="flex flex-col gap-1 border-t py-3 first:border-t-0 focus-visible:-outline-offset-2"
    >
      <span
        className={cn(
          'text-ui font-semibold text-pretty break-words',
          finding.state === 'not_now' ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {finding.what}
      </span>
      {facts ? (
        <span className="text-caption text-muted-foreground">
          {/* Its project's name opens the project's panel in place (PLAN-V40 choice 43). */}
          {finding.deal_name && facts.startsWith(finding.deal_name) ? (
            <>
              <ProjectName id={finding.project_id} name={finding.deal_name} />
              {facts.slice(finding.deal_name.length)}
            </>
          ) : (
            facts
          )}
        </span>
      ) : null}
      {finding.why ? (
        <span className="text-ui text-pretty break-words text-foreground">{finding.why}</span>
      ) : null}
      {finding.quote ? (
        <span className="text-caption text-pretty break-words text-muted-foreground">
          “{finding.quote}”{/* Who said it and when stay on one line together. */}
          {said ? (
            <>
              {' '}
              <span className="whitespace-nowrap">· {said}</span>
            </>
          ) : null}
        </span>
      ) : null}

      {askProject || askOwner ? (
        <div className="flex flex-wrap gap-3 pt-2">
          {askProject ? (
            <Picker
              id={projectId}
              label={WHICH_PROJECT}
              value={project}
              onChange={setProject}
              options={projectsOf(meeting.data)}
            />
          ) : null}
          {askOwner ? (
            <Picker
              id={ownerId}
              label={WHO_OWNS_IT}
              value={owner}
              onChange={setOwner}
              options={(meeting.data?.team ?? []).map((person) => ({
                value: person.id,
                label: person.name,
              }))}
            />
          ) : null}
        </div>
      ) : null}

      {/* Said once: a refusal that came first says it in the server's words, under the buttons. */}
      {canSend && tooLate && finding.state === 'new' && !problem ? (
        <p className="flex items-start gap-1.5 pt-1 text-caption text-pretty text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0">{POINT_TOO_LATE}</span>
        </p>
      ) : null}
      <div ref={buttons} className="flex flex-wrap items-center gap-2 pt-1">
        {finding.state === 'new' ? (
          canSend ? (
            <>
              {tooLate ? null : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!ready}
                  aria-disabled={move.isPending || undefined}
                  aria-busy={move.isPending || undefined}
                  onClick={add}
                  className={WAITS}
                >
                  {finding.button}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-disabled={move.isPending || undefined}
                onClick={() => {
                  press({ finding: finding.id, move: 'not-now' })
                }}
                className={WAITS}
              >
                {NOT_NOW}
              </Button>
            </>
          ) : null
        ) : (
          <>
            {finding.state === 'added' ? (
              <Badge variant="pass">
                <CircleCheck aria-hidden="true" />
                {finding.done_words}
              </Badge>
            ) : (
              // The app's own "Not now": a grey outline with the circled minus.
              <Badge variant={NOT_NOW_MARK.variant}>
                <NOT_NOW_MARK.icon aria-hidden="true" />
                {NOT_NOW}
              </Badge>
            )}
            {canSend && !(tooLate && finding.state === 'added') ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-disabled={move.isPending || undefined}
                aria-label={`${UNDO}: ${finding.what}`}
                onClick={() => {
                  press({ finding: finding.id, move: 'undo' })
                }}
                className={WAITS}
              >
                <ICONS.undo aria-hidden="true" />
                {UNDO}
              </Button>
            ) : null}
          </>
        )}
      </div>
      {problem ? (
        <p role="alert" className="text-caption text-pretty text-destructive-ink">
          {problem.detail ?? problem.title}
        </p>
      ) : null}
    </li>
  )
}

function projectsOf(meeting: Meeting | undefined): { value: string; label: string }[] {
  const seen = new Set<string>()
  const options: { value: string; label: string }[] = []
  for (const item of meeting?.items ?? []) {
    if (item.project_id === null || seen.has(item.project_id)) continue
    seen.add(item.project_id)
    options.push({ value: item.project_id, label: item.deal_name })
  }
  return options
}

function Picker({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string
  label: string
  value: string | null
  onChange: (value: string) => void
  options: readonly { value: string; label: string }[]
}) {
  return (
    <div className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value ?? undefined} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={PICK} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** The findings of one kind, as a list. */
export function FindingList({
  findings,
  minutes,
  canSend,
}: {
  findings: readonly Finding[]
  minutes: Minutes
  canSend: boolean
}) {
  return (
    <ul className="flex flex-col">
      {findings.map((finding) => (
        <FindingItem key={finding.id} finding={finding} minutes={minutes} canSend={canSend} />
      ))}
    </ul>
  )
}

/**
 * The card beside the summary: an invite to upload a transcript, AI at work on one, or what it
 * found. A reader sees what was found, and nothing before.
 */
export function FoundCard({
  minutes,
  canSend,
  reading,
  onUpload,
}: {
  minutes: Minutes
  canSend: boolean
  /** AI is reading a transcript for this meeting now. */
  reading: boolean
  onUpload: () => void
}) {
  const titleId = useId()
  const noTranscript = minutes.transcript_read_at === null
  // Whether AI is on, before inviting an upload it would refuse.
  const meeting = useMeeting(minutes.id, canSend && noTranscript && !reading)

  if (reading) {
    return (
      <section
        aria-labelledby={titleId}
        data-slot="minutes-found"
        className="flex flex-col gap-2 rounded-lg border bg-card p-4 sm:p-6"
      >
        <AiWorking
          state="working"
          verb="Reading"
          subject="the transcript"
          titleAs="h2"
          titleId={titleId}
        />
        <p className="text-caption text-muted-foreground">{READ_TIME}</p>
      </section>
    )
  }

  if (noTranscript) {
    if (!canSend) return null
    const off = meeting.data?.ai_on === false
    return (
      <section
        aria-labelledby={titleId}
        data-slot="minutes-invite"
        className="flex flex-col items-start gap-2 rounded-lg border bg-card p-4 sm:p-6"
      >
        <h2 id={titleId} className="text-section font-semibold text-balance text-foreground">
          {INVITE_TITLE}
        </h2>
        <p className="text-ui text-pretty text-muted-foreground">
          {off ? AI_OFF_RECOMMENDS : INVITE_LINE}
        </p>
        {off ? null : (
          <Button type="button" variant="outline" className="mt-2" onClick={onUpload}>
            <ICONS.uploadTranscript aria-hidden="true" />
            {UPLOAD}
          </Button>
        )}
      </section>
    )
  }

  const recommends = minutes.findings.filter((finding) => finding.kind === 'recommend')
  const missed = minutes.findings.filter((finding) => finding.kind === 'missed')
  return (
    <section
      aria-labelledby={titleId}
      data-slot="minutes-found"
      className="flex flex-col gap-3 rounded-lg border bg-card p-4 sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 id={titleId} className="text-section font-semibold text-balance text-foreground">
            {AI_RECOMMENDS}
          </h2>
          <Badge variant="outline">
            <ICONS.uploadTranscript aria-hidden="true" />
            {fromTranscript(minutes.transcript_source)}
          </Badge>
        </div>
        {/* AI wrote each point: each one is checked as it is added. */}
        <AiMadeMark use />
      </div>
      {recommends.length === 0 && missed.length === 0 ? (
        <p className="text-ui text-pretty text-muted-foreground">{NOTHING_FOUND}</p>
      ) : (
        <p className="text-caption text-pretty text-muted-foreground">
          {foundWords(missed.length, recommends.length)}
        </p>
      )}
      {recommends.length > 0 ? (
        <FindingList findings={recommends} minutes={minutes} canSend={canSend} />
      ) : null}
      {missed.length > 0 ? (
        <div className="flex flex-col gap-1 border-t pt-3">
          <h3 className="text-body font-semibold text-balance text-foreground">{MISSED}</h3>
          <FindingList findings={missed} minutes={minutes} canSend={canSend} />
        </div>
      ) : null}
    </section>
  )
}
