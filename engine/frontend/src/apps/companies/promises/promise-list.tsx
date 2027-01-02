/**
 * What we promised a company, as a list (PLAN-V41 T3-3, choice 35). The same rows on a meeting, on
 * its pre-read and in its brief.
 *
 * - **A row:** what we said we'd do, then one quiet line: where and when it was said, the day it
 *   names, and its task in HubSpot ("In HubSpot tasks", or "Looks done" once it is closed). Where
 *   it was said is a button, as an AI line's source is everywhere: it opens the words in the note.
 * - **Late** is Ochre with its clock and its words, as an overdue task is, never colour alone.
 * - **Its buttons:** Done, Make it a task (the Assistant's own card, which holds 5 seconds with
 *   Undo) and Not a promise. Done and Not a promise act at once, with Undo (`decide.ts`). One with
 *   a task has no second "Make it a task". A Viewer reads, with no buttons.
 * - **The first 5 show,** then "Show all", as a company's People and Activity do.
 * - **Under it:** how many more there are, the server's own line when HubSpot didn't answer about
 *   the tasks, and the AI-made mark, as AI found them and wrote what each one says.
 * - **The focus** goes to the next row as one leaves, else to the one before, else to the list. It
 *   goes to Done as "Make it a task" goes.
 */
import { useQueryClient } from '@tanstack/react-query'
import {
  CalendarCheck,
  CircleCheck,
  Clock,
  ListTodo,
  PhoneCall,
  type LucideIcon,
} from 'lucide-react'
import { useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useMe } from '@/api/hooks/auth'
import type { ClientPromise, CompanyPromises } from '@/api/hooks/promises'
import type { Company } from '@/apps/assistant/card/draft'
import { openCard } from '@/apps/assistant/card/store'
import { useCanWrite } from '@/auth/can'
import { AiMadeMark } from '@/components/ai-working'
import { ListExit, ListExitItem } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useHandOnFocus } from '@/lib/focus'
import { melbourneDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ROWS_SHOWN } from '../activity-rows'
import { ShowAll } from '../show-all'
import { decidePromise } from './decide'
import { promiseTask } from './rules'
import {
  DONE,
  dueWords,
  IN_TASKS,
  LOOKS_DONE,
  MAKE_TASK,
  moreWords,
  NOT_A_PROMISE,
  promisesWords,
} from './words'

/** As a company's page has them: a call, and a meeting that was held. */
const SAID_IN: Readonly<Record<ClientPromise['source'], LucideIcon>> = {
  call: PhoneCall,
  meeting: CalendarCheck,
}

/** The focus goes to a row: to where its promise was said, its first button. */
function focusOnRow(row: Element | undefined): boolean {
  const said = row?.querySelector<HTMLElement>('[data-slot="promise-said"]')
  if (!said) return false
  said.focus({ preventScroll: true })
  said.scrollIntoView({ block: 'nearest' })
  return true
}

/** A small mark in a row's quiet line: words, with an icon for a state. */
function Mark({
  icon: Icon,
  ink,
  children,
}: {
  icon?: LucideIcon
  ink?: string
  children: ReactNode
}) {
  return (
    <span className={cn('inline-flex min-h-6 items-center gap-1.5 touch:min-h-8', ink)}>
      {Icon ? <Icon aria-hidden="true" className="size-3.5 shrink-0" /> : null}
      {children}
    </span>
  )
}

/** "Make it a task". It goes once the task is there, and its focus goes to Done. */
function TaskButton({
  heard,
  done,
  onClick,
}: {
  heard: ReactNode
  done: RefObject<HTMLButtonElement | null>
  onClick: () => void
}) {
  const own = useRef<HTMLButtonElement>(null)
  useHandOnFocus(own, () => {
    done.current?.focus({ preventScroll: true })
  })
  return (
    <Button ref={own} type="button" variant="outline" size="sm" onClick={onClick}>
      {MAKE_TASK}
      {heard}
    </Button>
  )
}

function PromiseRow({
  promise,
  company,
  today,
  canWrite,
  onDecide,
}: {
  promise: ClientPromise
  company: Company
  today: string
  canWrite: boolean
  onDecide: (state: 'done' | 'not_a_promise') => void
}) {
  const signIn = useMe().data
  const done = useRef<HTMLButtonElement>(null)
  const due = dueWords(promise, today)
  const SaidIn = SAID_IN[promise.source]
  // Said after each button's word, as every row has the same ones (DESIGN.md "Actions and forms").
  const heard = <span className="sr-only">: {promise.words}</span>
  return (
    <Collapsible className="grid gap-x-6 gap-y-2 py-3 @2xl:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="font-semibold break-words text-foreground">{promise.words}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-muted-foreground">
          <CollapsibleTrigger
            data-slot="promise-said"
            className="inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-sm text-left underline decoration-input underline-offset-4 transition-colors duration-150 hover:text-foreground hover:decoration-current touch:min-h-11"
          >
            <SaidIn aria-hidden="true" className="size-3.5 shrink-0" />
            <span>
              {promise.said}
              {heard}
            </span>
          </CollapsibleTrigger>
          {due ? (
            <Mark
              icon={promise.late ? Clock : undefined}
              ink={promise.late ? 'text-review-ink' : undefined}
            >
              {due}
            </Mark>
          ) : null}
          {promise.task_state === 'open' ? <Mark icon={ListTodo}>{IN_TASKS}</Mark> : null}
          {promise.task_state === 'done' ? (
            <Mark icon={CircleCheck} ink="text-pass-ink">
              {LOOKS_DONE}
            </Mark>
          ) : null}
        </div>
        <CollapsibleContent>
          <blockquote className="max-w-prose pt-1 text-pretty break-words whitespace-pre-line text-foreground">
            “{promise.quote}”
          </blockquote>
        </CollapsibleContent>
      </div>
      {canWrite ? (
        // A little tighter on a phone, so the three stay on one line at 360px.
        <div className="flex flex-wrap items-start gap-2 max-sm:gap-1.5">
          <Button
            ref={done}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onDecide('done')
            }}
          >
            {DONE}
            {heard}
          </Button>
          {promise.task_state === null ? (
            <TaskButton
              heard={heard}
              done={done}
              onClick={() => {
                const by = signIn?.state === 'signed_in' ? signIn.user.id : null
                openCard({ kind: 'draft', draft: promiseTask(promise, company, by) })
              }}
            />
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="max-sm:px-1.5"
            onClick={() => {
              onDecide('not_a_promise')
            }}
          >
            {NOT_A_PROMISE}
            {heard}
          </Button>
        </div>
      ) : null}
    </Collapsible>
  )
}

export interface PromiseListProps {
  company: Company
  list: CompanyPromises
  /** The id of what names the list: its heading, or "2 promises" on a row. */
  labelledBy: string
}

export function PromiseList({ company, list, labelledBy }: PromiseListProps) {
  const client = useQueryClient()
  const canWrite = useCanWrite('companies.meetings')
  const listId = useId()
  const [all, setAll] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const today = melbourneDate()
  const here = list.promises.length
  const more = list.total - here

  /** The rows on screen. One that is leaving is inert, and isn't counted. */
  const rows = (): HTMLElement[] => [
    ...(box.current?.querySelectorAll<HTMLElement>('[data-slot="promise"]:not([inert])') ?? []),
  ]

  const decide = (promise: ClientPromise, state: 'done' | 'not_a_promise'): void => {
    const now = rows()
    const place = now.findIndex((row) => row.dataset.promise === promise.id)
    if (!focusOnRow(now[place + 1] ?? now[place - 1])) box.current?.focus({ preventScroll: true })
    decidePromise(client, company.key, promise, state)
  }

  return (
    <div
      ref={box}
      data-slot="promise-list"
      // The focus can land here, when the last one leaves.
      tabIndex={-1}
      className="@container flex flex-col gap-2 text-ui outline-none"
    >
      <ListExit id={listId} aria-labelledby={labelledBy} className="flex flex-col divide-y">
        {(all ? list.promises : list.promises.slice(0, ROWS_SHOWN)).map((promise) => (
          <ListExitItem
            key={promise.id}
            data-slot="promise"
            data-promise={promise.id}
            // Close under its heading: the 12px around a row are for the lines between two.
            className="first:*:pt-1"
          >
            <PromiseRow
              promise={promise}
              company={company}
              today={today}
              canWrite={canWrite}
              onDecide={(state) => {
                decide(promise, state)
              }}
            />
          </ListExitItem>
        ))}
      </ListExit>
      {here > ROWS_SHOWN ? (
        <ShowAll open={all} onChange={setAll} controls={listId} what={promisesWords(here)} />
      ) : null}
      {more > 0 ? <p className="text-muted-foreground">{moreWords(more)}</p> : null}
      {list.sentence ? (
        <p data-slot="promise-sentence" className="text-caption text-pretty text-muted-foreground">
          {list.sentence}
        </p>
      ) : null}
      <AiMadeMark brief />
    </div>
  )
}
