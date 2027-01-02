/**
 * The top bar's "Running" sign (PLAN-V36 T5-2, choices 19 to 21, from PLAN-V31 T2-4's "AI
 * working"), and the "done" notice (PLAN-V31 choice 20).
 *
 * - **The sign** says "Running: 2" while your own work runs: the number counts only yours. While
 *   only shared jobs run (or, for the Platform admin, someone else's work), it says "Running" with
 *   no number. While nothing runs, nothing shows. It is still: nothing pulses, spins or loops
 *   (DESIGN.md "Motion"). It is drawn from the server's answer (`GET /running`), so a reload
 *   keeps it.
 * - **A click opens the list,** in three groups, each only when it holds something:
 *   - "Yours": each task with its verb and subject ("Reviewing Northwind's deal"), its step when
 *     the server counts them ("Step 2 of 3: Checking HubSpot"), when it started, a link to its
 *     page, and Stop where Stop exists today (your own Lead Finder run, never for a Viewer: the
 *     server says, `can_stop`). Below the running ones, what ended in the last 10 minutes.
 *   - "Running for everyone": the shared jobs you may see (choice 17), each with its title,
 *     "Started by the schedule at 6:30 am" and a link. Never a person's name or a number.
 *   - "Everyone's work": for the Platform admin only, everyone else's own work, with who started
 *     it.
 *   While nothing runs, "Nothing is running now." comes first. For the Platform admin, "See all
 *   schedules" goes to Admin, Schedules. While the list is open it stays, even when the last task
 *   ends.
 * - **The notice** is for your own work only: a task this tab saw running that turns ready or
 *   failed while you are on another page says so in a toast, with Open: "Deal review ready:
 *   Northwind". Once per task, even after a reload (`./ai-work-memory.ts`). A page whose panel you
 *   closed is another page too: Calendar's Board, after "How did it go?".
 * - **When it asks** is in `useRunning`: once at the start, again when the window gets focus,
 *   every 5 seconds while your own work runs, every 30 while only the rest runs, never while
 *   nothing runs, and after any change that worked.
 * - **Only for someone the app knows:** signed in, or sign-in off. Signed out, it asks nothing.
 *
 * The sign is the shell's own, beside the projects' buttons in the top bar, which loads this file
 * late, so the first visit stays as it was. It is a button with its words as its name ("Running:
 * 2"); on a phone it shows the count beside the icon, and it is at least 44px wide on touch.
 * Opening the list puts the focus on its first row's link, never on Stop. A row links only to a
 * page the person's ticks open: the server leaves the link out otherwise.
 */
import { useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CircleCheck, Cpu, Square, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useCancelRun, useMe, type SignIn } from '@/api/hooks'
import {
  anythingRuns,
  useRunning,
  type AiWorkItem,
  type SharedJobItem,
  type TheirWorkItem,
  type YourWorkItem,
} from '@/api/hooks/ai-work'
import { isPlatformAdmin } from '@/auth/can'
import {
  asSentence,
  byWords,
  doneWords,
  endedWords,
  EVERYONES_WORK,
  failedWords,
  NOTHING_RUNNING,
  OPEN_WORK,
  RUNNING,
  RUNNING_FOR_EVERYONE,
  runningTitle,
  runningWords,
  SEE_ALL_SCHEDULES,
  SHARED_ENDED,
  sharedStartWords,
  startedWords,
  stepWords,
  STOP_WORK,
  stopLabel,
  STOPPING_WORK,
  YOURS,
} from '@/components/ai-working/words'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { formatRelative } from '@/lib/format'
import { leaveMessage } from '@/lib/message-focus'
import { toastProblem } from '@/lib/problems'
import { appPath } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import { missingYet, settleAnswer } from './ai-work-memory'
import { aiWorkToast } from './ai-work-toast'

/** How long a notice stays: long enough to read it and reach Open. A failure has more to read. */
const READY_MS = 10_000
const FAILED_MS = 15_000

/** Admin's Schedules tab: every job, for the Platform admin. */
const SCHEDULES_PATH = '/admin/schedules'

/** Whose work this is: the account's id, "everyone" with sign-in off, or null when signed out. */
function whoseWork(signIn: SignIn | undefined): string | null {
  if (signIn?.state === 'signed_in') return signIn.user.id
  if (signIn?.state === 'off') return 'everyone'
  return null
}

/** "3 minutes ago". A time a little ahead of this computer's clock reads "just now". */
function ago(at: string | null): string | null {
  if (at === null) return null
  const time = Date.parse(at)
  if (Number.isNaN(time)) return null
  return formatRelative(time, Math.max(Date.now(), time))
}

/** The notice for a task that ended: ready, or failed with why. Open goes to its page. */
function tellDone(item: AiWorkItem, open: (to: string) => void): void {
  const to = appPath(item.link)
  const action = to ? { action: { label: OPEN_WORK, onClick: () => open(to) } } : {}
  const id = aiWorkToast(item.id)
  if (item.status === 'failed') {
    toast.error(doneWords(item.kind, 'failed', item.subject), {
      id,
      description: failedWords(item.error),
      duration: FAILED_MS,
      ...action,
    })
  } else {
    toast.success(doneWords(item.kind, 'ready', item.subject), {
      id,
      duration: READY_MS,
      ...action,
    })
  }
}

type Standing = 'running' | 'ready' | 'failed'

/** Where a task stands, for the eye: a still dot while it runs, a tick, or a warning. */
function Mark({ status }: { status: Standing }) {
  return (
    <span aria-hidden="true" className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
      {status === 'running' ? (
        // Live: a still dot in the progress colour. Nothing pulses (DESIGN.md "Motion").
        <span className="size-2 rounded-xs bg-progress" />
      ) : status === 'failed' ? (
        <TriangleAlert className="size-4 text-destructive" />
      ) : (
        <CircleCheck className="size-4 text-muted-foreground" />
      )}
    </span>
  )
}

interface Line {
  text: string | null
  tone?: 'error'
}

/**
 * One row: its mark, its title and its lines, as a link to its page (one sentence a line for a
 * screen reader, so the lines don't run together), with an action beside it when it has one.
 */
function Row({
  status,
  title,
  lines,
  link,
  onOpen,
  action,
}: {
  status: Standing
  title: string
  lines: readonly Line[]
  link: string | null
  onOpen: () => void
  action?: ReactNode
}) {
  const shown = lines.filter((line): line is Line & { text: string } => Boolean(line.text))
  const to = appPath(link)
  const body = (
    <>
      <Mark status={status} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-ui font-semibold text-pretty text-foreground">{title}</span>
        {shown.map((line) => (
          <span
            key={line.text}
            className={cn(
              'text-caption text-pretty',
              line.tone === 'error' ? 'text-destructive-ink' : 'text-muted-foreground',
            )}
          >
            {line.text}
          </span>
        ))}
      </span>
    </>
  )
  const row = 'flex min-w-0 flex-1 items-start gap-3 rounded-sm px-2 py-2'
  return (
    <li data-running-row className="flex items-start gap-1">
      {to ? (
        <Link
          to={to}
          onClick={onOpen}
          aria-label={[title, ...shown.map((line) => line.text)].map(asSentence).join(' ')}
          className={cn(row, 'hover:bg-accent')}
        >
          {body}
        </Link>
      ) : (
        <div className={row}>{body}</div>
      )}
      {action}
    </li>
  )
}

/** A task's title and lines: its verb and subject, its step, why it failed, and when. */
function workLines(item: AiWorkItem): { title: string; lines: Line[] } {
  const running = item.status === 'running'
  const title = running
    ? runningTitle(item.kind, item.subject)
    : doneWords(item.kind, item.status === 'failed' ? 'failed' : 'ready', item.subject)
  const since = running ? ago(item.started_at) : ago(item.finished_at ?? item.started_at)
  return {
    title,
    lines: [
      { text: running ? stepWords(item.kind, item.stage, item.steps) : null },
      { text: item.status === 'failed' ? failedWords(item.error) : null, tone: 'error' },
      { text: since ? (running ? startedWords(since) : endedWords(since)) : null },
    ],
  }
}

/** Stop on your own run: the run page's own Stop, from the list (`POST /runs/{id}/cancel`). */
function StopButton({ item, title }: { item: YourWorkItem; title: string }) {
  const cancel = useCancelRun()
  const stopping = cancel.isPending
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="mt-1.5 shrink-0"
      disabled={stopping}
      aria-label={stopLabel(title)}
      onClick={() => {
        cancel.mutate(item.id, { onError: toastProblem })
      }}
    >
      <Square aria-hidden="true" />
      {stopping ? STOPPING_WORK : STOP_WORK}
    </Button>
  )
}

function YourRow({ item, onOpen }: { item: YourWorkItem; onOpen: () => void }) {
  const { title, lines } = workLines(item)
  return (
    <Row
      status={item.status}
      title={title}
      lines={lines}
      link={item.link}
      onOpen={onOpen}
      action={item.can_stop ? <StopButton item={item} title={title} /> : undefined}
    />
  )
}

function TheirRow({ item, onOpen }: { item: TheirWorkItem; onOpen: () => void }) {
  const { title, lines } = workLines(item)
  return (
    <Row
      status={item.status}
      title={title}
      lines={[{ text: byWords(item.by) }, ...lines]}
      link={item.link}
      onOpen={onOpen}
    />
  )
}

/** A shared job: its title, how it started and its page. Never who, and never a number. */
function SharedRow({ job, onOpen }: { job: SharedJobItem; onOpen: () => void }) {
  const ended = job.status === 'ended'
  return (
    <Row
      status={ended ? 'ready' : 'running'}
      title={job.title}
      lines={[
        { text: sharedStartWords(job.started_at, job.by_hand) },
        { text: ended ? SHARED_ENDED : null },
      ]}
      link={job.link}
      onOpen={onOpen}
    />
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h3 id={id} className="px-2 text-caption text-muted-foreground">
        {title}
      </h3>
      <ul className="flex flex-col">{children}</ul>
    </section>
  )
}

export function AiWorkSign() {
  const client = useQueryClient()
  const me = useMe().data
  const who = whoseWork(me)
  const { pathname, search } = useLocation()
  const address = pathname + search
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const work = useRunning({
    enabled: who !== null,
    keepAsking: (answer) => who !== null && missingYet(client, who, answer.yours, Date.now()),
  })
  const answer = work.data
  const seenAt = work.dataUpdatedAt

  // Each answer (and each page change): what of yours ended since it was seen running, told once.
  // Never a shared job's or someone else's (choice 21).
  useEffect(() => {
    if (who === null || answer === undefined) return
    for (const item of settleAnswer(client, who, answer.yours, seenAt, address)) {
      tellDone(item, (to) => {
        // Open may open a panel on this very page, which takes the focus.
        leaveMessage()
        void navigate(to)
      })
    }
  }, [client, who, answer, seenAt, address, navigate])

  if (who === null || answer === undefined || (!anythingRuns(answer) && !open)) return null

  const yours = answer.running
  const label = runningWords(yours)
  const everyone = answer.everyone ?? []
  // Said while nothing runs, above what ended lately, and alone when nothing did either.
  const nothing = !anythingRuns(answer)
  const close = (): void => {
    setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={label}
          className="shrink-0 gap-2 text-muted-foreground touch:h-11 touch:min-w-11 max-sm:px-2.5"
        >
          <Cpu aria-hidden="true" />
          <span aria-hidden="true" className="max-sm:hidden">
            {label}
          </span>
          {yours > 0 ? (
            <span aria-hidden="true" className="sm:hidden">
              {yours}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={panel}
        align="end"
        aria-labelledby={titleId}
        // The first row's link takes the focus, never Stop, so Enter twice can't stop a run
        // (PLAN-V36 T5-3). A first row with no link: the list itself, named "Running".
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const first = panel.current?.querySelector('[data-running-row]')
          ;(first?.querySelector<HTMLElement>('a[href]') ?? panel.current)?.focus()
        }}
        className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-2rem)] gap-3 overflow-y-auto p-2"
      >
        <PopoverTitle id={titleId} className="px-2 pt-1">
          {RUNNING}
        </PopoverTitle>
        {nothing ? (
          <p className="px-2 text-caption text-muted-foreground">{NOTHING_RUNNING}</p>
        ) : null}
        {answer.yours.length > 0 ? (
          <Group title={YOURS}>
            {answer.yours.map((item) => (
              <YourRow key={item.id} item={item} onOpen={close} />
            ))}
          </Group>
        ) : null}
        {answer.shared.length > 0 ? (
          <Group title={RUNNING_FOR_EVERYONE}>
            {answer.shared.map((job) => (
              <SharedRow key={job.job} job={job} onOpen={close} />
            ))}
          </Group>
        ) : null}
        {everyone.length > 0 ? (
          <Group title={EVERYONES_WORK}>
            {everyone.map((item) => (
              <TheirRow key={item.id} item={item} onOpen={close} />
            ))}
          </Group>
        ) : null}
        {isPlatformAdmin(me) ? (
          <Link
            to={SCHEDULES_PATH}
            onClick={close}
            className="flex items-center gap-2 border-t px-2 pt-3 pb-1 text-ui text-foreground hover:underline touch:min-h-11"
          >
            <CalendarClock aria-hidden="true" className="size-4 text-muted-foreground" />
            {SEE_ALL_SCHEDULES}
          </Link>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
