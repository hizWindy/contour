/**
 * The top bar's sign of AI work (PLAN-V31 T2-4, choice 19), and the "done" notice (choice 20).
 *
 * - **The sign** says "AI working: 2" while the person's own AI work runs, and nothing shows while
 *   none does. It is still: nothing pulses, spins or loops (DESIGN.md "Motion"). It is drawn from
 *   the server's answer (`GET /ai/work`), so a reload keeps it.
 * - **A click opens the list:** each task running, with its verb and subject ("Reviewing
 *   Northwind's deal"), its step when the server counts them ("Step 2 of 3: Checking HubSpot"),
 *   when it started, and a link to its page. Below them, what ended in the last 10 minutes, ready
 *   or failed, each with an icon and the word. While the list is open it stays, even when the last
 *   task ends.
 * - **The notice:** a task this tab saw running that turns ready or failed while the person is on
 *   another page says so in a toast, with Open: "Deal review ready: Northwind". A failure says it
 *   failed, with the server's plain words for why. Once per task, even after a reload
 *   (`./ai-work-memory.ts`).
 * - **When it asks** is in `useAiWork`: once at the start, again when the window gets focus, every
 *   5 seconds while something runs, and after any change that worked.
 * - **Only for someone the app knows:** signed in, or sign-in off. Signed out, it asks nothing.
 *
 * The sign is the shell's own, beside the projects' buttons in the top bar, which loads this file
 * late, so the first visit stays as it was. It is a button with its words as its name ("AI
 * working: 2"); on a phone it shows the count beside the AI icon.
 */
import { useQueryClient } from '@tanstack/react-query'
import { CircleCheck, Cpu, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useMe, type SignIn } from '@/api/hooks'
import { useAiWork, type AiWorkItem } from '@/api/hooks/ai-work'
import {
  AI_WORK_TITLE,
  aiWorkingWords,
  asSentence,
  doneWords,
  ENDED_LATELY,
  endedWords,
  failedWords,
  NOTHING_RUNNING,
  OPEN_WORK,
  RUNNING_NOW,
  runningTitle,
  startedWords,
  stepWords,
} from '@/components/ai-working/words'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { formatRelative } from '@/lib/format'
import { appPath } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import { missingYet, settleAnswer } from './ai-work-memory'

/** How long a notice stays: long enough to read it and reach Open. A failure has more to read. */
const READY_MS = 10_000
const FAILED_MS = 15_000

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
  const id = `ai-work-${item.id}`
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

/** Where a task stands, for the eye: a still dot while it runs, a tick, or a warning. */
function Mark({ status }: { status: AiWorkItem['status'] }) {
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

/** One task: what it is, how it stands and when, as a link to its page. */
function WorkRow({ item, onOpen }: { item: AiWorkItem; onOpen: () => void }) {
  const running = item.status === 'running'
  const title = running
    ? runningTitle(item.kind, item.subject)
    : doneWords(item.kind, item.status === 'failed' ? 'failed' : 'ready', item.subject)
  const step = running ? stepWords(item.kind, item.stage, item.steps) : null
  const why = item.status === 'failed' ? failedWords(item.error) : null
  const since = running ? ago(item.started_at) : ago(item.finished_at ?? item.started_at)
  const when = since ? (running ? startedWords(since) : endedWords(since)) : null
  const to = appPath(item.link)
  const body = (
    <>
      <Mark status={item.status} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-ui font-semibold text-pretty text-foreground">{title}</span>
        {step ? <span className="text-caption text-muted-foreground">{step}</span> : null}
        {why ? <span className="text-caption text-pretty text-destructive-ink">{why}</span> : null}
        {when ? <span className="text-caption text-muted-foreground">{when}</span> : null}
      </span>
    </>
  )
  const row = 'flex items-start gap-3 rounded-sm px-2 py-2'
  return (
    <li>
      {to ? (
        <Link
          to={to}
          onClick={onOpen}
          // One sentence a line, so a screen reader doesn't run the lines together.
          aria-label={[title, step, why, when]
            .filter((line): line is string => Boolean(line))
            .map(asSentence)
            .join(' ')}
          className={cn(row, 'hover:bg-accent')}
        >
          {body}
        </Link>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  )
}

function WorkPart({
  title,
  items,
  empty,
  onOpen,
}: {
  title: string
  items: readonly AiWorkItem[]
  empty?: string
  onOpen: () => void
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h3 id={id} className="px-2 text-caption text-muted-foreground">
        {title}
      </h3>
      {items.length > 0 ? (
        <ul className="flex flex-col">
          {items.map((item) => (
            <WorkRow key={item.id} item={item} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="px-2 text-caption text-muted-foreground">{empty}</p>
      )}
    </section>
  )
}

export function AiWorkSign() {
  const client = useQueryClient()
  const who = whoseWork(useMe().data)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const titleId = useId()
  const work = useAiWork({
    enabled: who !== null,
    keepAsking: (answer) => who !== null && missingYet(client, who, answer.items, Date.now()),
  })
  const answer = work.data
  const seenAt = work.dataUpdatedAt

  // Each answer (and each page change): what ended since it was seen running, told once.
  useEffect(() => {
    if (who === null || answer === undefined) return
    for (const item of settleAnswer(client, who, answer.items, seenAt, pathname)) {
      tellDone(item, (to) => {
        void navigate(to)
      })
    }
  }, [client, who, answer, seenAt, pathname, navigate])

  const running = answer?.running ?? 0
  if (who === null || answer === undefined || (running === 0 && !open)) return null

  const label = running > 0 ? aiWorkingWords(running) : AI_WORK_TITLE
  const now = answer.items.filter((item) => item.status === 'running')
  const ended = answer.items.filter((item) => item.status !== 'running')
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
          className="shrink-0 gap-2 text-muted-foreground touch:h-11 max-sm:px-2.5"
        >
          <Cpu aria-hidden="true" />
          <span aria-hidden="true" className={cn(running > 0 && 'max-sm:hidden')}>
            {label}
          </span>
          {running > 0 ? (
            <span aria-hidden="true" className="sm:hidden">
              {running}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-labelledby={titleId}
        className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-2rem)] gap-3 overflow-y-auto p-2"
      >
        <PopoverTitle id={titleId} className="px-2 pt-1">
          {AI_WORK_TITLE}
        </PopoverTitle>
        <WorkPart title={RUNNING_NOW} items={now} empty={NOTHING_RUNNING} onOpen={close} />
        {ended.length > 0 ? <WorkPart title={ENDED_LATELY} items={ended} onOpen={close} /> : null}
      </PopoverContent>
    </Popover>
  )
}
