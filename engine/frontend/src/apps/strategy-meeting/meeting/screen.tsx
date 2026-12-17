/**
 * The meeting screen with a meeting open (PLAN-V38 T4-3, choices 23 to 25 and 34): what the chair
 * puts on a shared screen in the weekly strategy meeting, one project at a time. It answers "What
 * did we agree?".
 *
 * - **The kit's frame** (`MeetingFrame`): the top bar on the bar's glass ("‹ Key projects", the
 *   meeting's name, "Started 9:00 am · 22:14", "4 of 18 discussed · 3 actions", End meeting), and
 *   from 1280px three columns: the agenda, the project and "So far". Under 1280px the agenda and
 *   "So far" open from the top bar.
 * - **The step on screen is this screen's own,** from the meeting's `at_step` when it opens. Each
 *   move is sent through the outbox (`./use-outbox.ts`), so it is never lost and its answer never
 *   moves the screen back. Next marks the project discussed; "Nothing to discuss" moves on with
 *   that mark instead; the agenda and Previous only move.
 * - **Keys:** → and ← move (not while typing, or with a dialog, a menu or a list open), V starts
 *   and stops Talk, and Esc asks before leaving (or, while Talk listens, stops it and puts what it
 *   heard in the box). → and ← go through the box to type in while it is empty.
 * - **The push** to the next project slides 24px and fades, on the motion kit's springs, the way
 *   the move went; with reduced motion the project changes at once. A screen reader hears where
 *   the screen is: "2 of 19: Northwind Logistics".
 * - **Ending** waits for what is still in this browser (a mark, a note), then AI writes the minutes
 *   and the Minutes page opens. A slow answer counts as ended: the server ends the meeting first.
 * - **Talk** is the app's own mic, with the voice tool the Admin picked. It needs a Companies tick
 *   to read that setting; without one, or with the tool set to typing, the card is typed only. On
 *   a tablet and a phone it is a large button pinned at the bottom.
 *
 * Someone who can open the meeting but not run it (a Viewer) moves through it on their own
 * screen, and nothing is sent or added.
 */
import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, m, useIsPresent, type Variants } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import { problemKind } from '@/api/connection'
import { useCallNoteOptions, voiceToolOf } from '@/api/hooks/call-note-counts'
import { strategyKeys } from '@/api/hooks/strategy-meeting'
import { isPlainV, somethingElseOpen } from '@/apps/assistant/voice/keys'
import { useCan } from '@/auth/can'
import { INSTANT, springs } from '@/components/motion/springs'
import { useStill } from '@/components/motion/use-still'
import { Button } from '@/components/ui/button'
import { melbourneDate } from '@/lib/format'
import { isTyping } from '@/lib/is-typing'
import { useMediaQuery } from '@/lib/use-media-query'
import { MeetingFrame, type MeetingFrameProps } from '../kit'
import { dayWords } from '../kit/words'
import { MINUTES_PATH, STRATEGY_MEETING, STRATEGY_MEETING_PATH } from '../names'
import { Agenda } from './agenda'
import { AgreeCard, NOTE_MAX } from './agree'
import {
  endMeeting,
  meetingKeys,
  VOICE_TICKS,
  type Meeting,
  type MeetingItem,
  type StepMark,
} from './api'
import { EndDialog, LeaveDialog } from './dialogs'
import { Foot, type Ending } from './foot'
import { nameOf } from './items'
import { LastActions } from './last-actions'
import type { OutEntry, OutNote } from './outbox'
import { ProjectCard } from './project'
import { SoFar } from './so-far'
import { TalkBar } from './talk'
import { useOutbox, useReadAgain } from './use-outbox'
import { useTalk } from './use-talk'
import {
  arrivedWords,
  clockWords,
  END_MEETING,
  LAST_ACTIONS,
  progressWords,
  STOP_TALK_FIRST,
  waitToEndWords,
} from './words'

/** Talk is pinned at the bottom under a laptop's width: a tablet and a phone. */
const PINNED = '(max-width: 1023px)'

/** The box to type what was agreed, as it is marked (`./agree.tsx`). */
const NOTE_BOX = '[data-slot="meeting-note-input"]'

/**
 * A key that types: into a box, a select or through an input method. The box to type what was
 * agreed lets → and ← through while it is empty: there is nothing in it to move along, so the
 * chair goes on to the next project straight after adding a note.
 */
function typingKey(event: KeyboardEvent): boolean {
  const { target } = event
  const emptyNoteBox =
    target instanceof HTMLInputElement && target.matches(NOTE_BOX) && target.value === ''
  if (emptyNoteBox && !event.isComposing && event.key.startsWith('Arrow')) return false
  return isTyping(event)
}

/** The projects with the marks this screen sent and the server hasn't answered yet. */
function withMarks(items: readonly MeetingItem[], entries: readonly OutEntry[]): MeetingItem[] {
  const marks = new Map<string, StepMark>()
  for (const entry of entries) {
    if (entry.kind === 'step' && entry.projectId && entry.mark)
      marks.set(entry.projectId, entry.mark)
  }
  if (marks.size === 0) return [...items]
  return items.map((item) => {
    const mark = item.project_id ? marks.get(item.project_id) : undefined
    return mark
      ? {
          ...item,
          discussed: mark === 'discussed',
          nothing_to_discuss: mark === 'nothing_to_discuss',
        }
      : item
  })
}

/** Where a person's draft for a project is kept, by the project's id. */
function draftKey(projectId: string | null): string {
  return projectId ?? 'none'
}

/** "22:14": how long the meeting has run, a second at a time. */
function useClock(since: string): string {
  const start = Date.parse(since)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => {
      window.clearInterval(timer)
    }
  }, [])
  return clockWords(Number.isFinite(start) ? (now - start) / 1000 : 0)
}

/** The frame with its clock: only the frame draws again each second, not the project. */
function Framed({ startedAt, ...frame }: Omit<MeetingFrameProps, 'clock'> & { startedAt: string }) {
  const clock = useClock(startedAt)
  return <MeetingFrame {...frame} clock={clock} />
}

/** The push: in from the side the move went to, out to the other. */
const PUSH: Variants = {
  enter: (direction: number) => ({ x: 24 * direction, opacity: 0 }),
  shown: { x: 0, opacity: 1, transition: springs.smooth },
  leave: (direction: number) => ({ x: -24 * direction, opacity: 0, transition: springs.exit }),
}

function StepView({ direction, children }: { direction: number; children: ReactNode }) {
  const still = useStill()
  const present = useIsPresent()
  return (
    <m.div
      data-slot="meeting-step"
      custom={direction}
      variants={PUSH}
      initial={still ? false : 'enter'}
      animate="shown"
      exit={still ? undefined : 'leave'}
      transition={still ? INSTANT : undefined}
      // The step leaving stays for its 150ms, out of reach.
      aria-hidden={present ? undefined : true}
      inert={!present}
      className="flex flex-col gap-4"
    >
      {children}
    </m.div>
  )
}

export interface MeetingScreenProps {
  meeting: Meeting
  /** This person runs the meeting: moves are sent, notes saved, and End meeting is theirs. */
  canRun: boolean
}

export function MeetingScreen({ meeting, canRun }: MeetingScreenProps) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const still = useStill()
  const today = melbourneDate()
  const readAgain = useReadAgain()
  const outbox = useOutbox(meeting.id, readAgain)
  const { entries, offline, dismissed } = outbox.state

  const [step, setStep] = useState(() =>
    Math.min(Math.max(meeting.at_step, 0), Math.max(meeting.steps - 1, 0)),
  )
  const [direction, setDirection] = useState(1)
  const [arrived, setArrived] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [leaving, setLeaving] = useState(false)
  const [asking, setAsking] = useState(false)
  const [ending, setEnding] = useState<Ending>('no')
  const endWait = useRef<AbortController | null>(null)
  const stepBox = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  /** Where the focus goes once the next step is there: it was in the step that leaves. */
  const refocus = useRef<'box' | 'title' | null>(null)

  const items = useMemo(() => withMarks(meeting.items, entries), [meeting.items, entries])
  const byStep = useMemo(() => new Map(items.map((item) => [item.step, item])), [items])
  const item = step > 0 ? (byStep.get(step) ?? null) : null
  const last = step >= meeting.steps - 1
  const nextName = last ? null : nameOf(byStep.get(step + 1))
  const discussed = items.filter((one) => one.discussed).length
  const notesToSend = entries.filter(
    (entry): entry is OutNote => entry.kind === 'note' && !entry.refused,
  ).length

  // Talk: the app's own mic, with the voice tool the Admin picked.
  const readsVoice = useCan(...VOICE_TICKS)
  const options = useCallNoteOptions(canRun && readsVoice)
  const tool = canRun && readsVoice ? voiceToolOf(options.data) : 'typing'
  const names = useMemo(
    () => [
      ...meeting.team.map((person) => person.name),
      ...meeting.items
        .map((one) => one.company_name)
        .filter((name): name is string => Boolean(name)),
    ],
    [meeting.team, meeting.items],
  )
  const { addNote } = outbox
  const onSaid = useCallback(
    (text: string, tag: string | null) => {
      addNote(text.slice(0, NOTE_MAX), tag)
    },
    [addNote],
  )
  const onCut = useCallback((text: string, tag: string | null) => {
    const key = draftKey(tag)
    setDrafts((now) => ({ ...now, [key]: [now[key]?.trim(), text].filter(Boolean).join(' ') }))
  }, [])
  const talk = useTalk({ tool, names, onSaid, onCut })
  const talking = talk.phase !== 'idle'
  const talkHere = canRun && talk.available && item !== null && ending === 'no'
  const pinned = useMediaQuery(PINNED)
  const endBlocked = talking
    ? STOP_TALK_FIRST
    : notesToSend > 0
      ? waitToEndWords(notesToSend)
      : null

  const move = (to: number, mark: StepMark | null): void => {
    if (to < 0 || to >= meeting.steps || ending !== 'no') return
    const here = byStep.get(step)
    const project = mark && here?.project_id ? here.project_id : null
    if (to === step && !project) return
    moved.current = true
    if (to !== step) {
      // The step that leaves turns inert, and the browser would drop a focus inside it.
      const active = document.activeElement
      if (active instanceof HTMLElement && stepBox.current?.contains(active)) {
        refocus.current = active.matches(NOTE_BOX) ? 'box' : 'title'
      }
      setDirection(to > step ? 1 : -1)
      setStep(to)
      setArrived(arrivedWords(to, meeting.steps, to === 0 ? LAST_ACTIONS : nameOf(byStep.get(to))))
    }
    if (canRun) outbox.addStep(to, project, project ? mark : null)
  }
  const next = (): void => {
    if (!last) move(step + 1, item && !item.discussed ? 'discussed' : null)
  }
  const previous = (): void => {
    if (step > 0) move(step - 1, null)
  }
  const nothing = (): void => {
    if (!item || !canRun) return
    move(last ? step : step + 1, item.nothing_to_discuss ? null : 'nothing_to_discuss')
  }
  const toggleTalk = (): void => {
    if (item) talk.toggle(item.project_id)
  }

  /** The meeting ended: the Minutes page opens, and the tab's other pages read again. */
  const finish = (): void => {
    void client.invalidateQueries({
      queryKey: strategyKeys.all,
      predicate: (query) => query.queryKey[1] !== 'meeting',
    })
    void Promise.resolve(navigate(MINUTES_PATH)).then(() => {
      client.removeQueries({ queryKey: meetingKeys.current() })
    })
  }

  const end = (markLast: boolean): void => {
    if (ending !== 'no' || !canRun || endBlocked) return
    if (markLast && item?.project_id && !item.discussed && !item.nothing_to_discuss) {
      outbox.addStep(step, item.project_id, 'discussed')
    }
    const wait = new AbortController()
    endWait.current = wait
    setEnding('waiting')
    outbox
      .whenSent(wait.signal)
      .then(async () => {
        setEnding('writing')
        try {
          await endMeeting(meeting.id)
        } catch (error) {
          // A slow answer: the server ended the meeting first, and AI writes on. Ended twice too.
          const problem = toApiProblem(error)
          if (problemKind(problem) !== 'timeout' && problem.code !== 'meeting_not_open') throw error
        }
        finish()
      })
      .catch((error: unknown) => {
        if (wait.signal.aborted) return
        setEnding('no')
        const problem = toApiProblem(error)
        toast.error(problem.title, { description: problem.detail ?? undefined })
      })
  }
  const keepGoing = (): void => {
    endWait.current?.abort()
    setEnding('no')
  }

  // The keys, with the newest state each time: one listener for the screen's life.
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined)
  useEffect(() => {
    keys.current = (event) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        if (isTyping(event) || somethingElseOpen()) return
        event.preventDefault()
        if (talking) talk.cancel()
        else setLeaving(true)
        return
      }
      if (isPlainV(event)) {
        if (!talkHere) return
        event.preventDefault()
        toggleTalk()
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (typingKey(event) || somethingElseOpen()) return
      if (event.key === 'ArrowRight' && !last) {
        event.preventDefault()
        next()
      } else if (event.key === 'ArrowLeft' && step > 0) {
        event.preventDefault()
        previous()
      }
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      keys.current(event)
    }
    document.addEventListener('keydown', listener)
    return () => {
      document.removeEventListener('keydown', listener)
    }
  }, [])

  // The focus that was in the step that left goes to the same place in the new one: the box to
  // type in, or the step's title.
  useEffect(() => {
    const want = refocus.current
    refocus.current = null
    if (!want) return
    const shown = stepBox.current?.querySelector('[data-slot="meeting-step"]:not([inert])')
    const target = shown?.querySelector<HTMLElement>(want === 'box' ? NOTE_BOX : 'h2')
    ;(target ?? shown?.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true })
  }, [step])

  // A move from low on the page brings the next project's top into view, under the top bar.
  useEffect(() => {
    if (!moved.current) return
    const box = stepBox.current
    if (!box) return
    const bar =
      document.querySelector('[data-slot="meeting-bar"]')?.getBoundingClientRect().bottom ?? 0
    if (box.getBoundingClientRect().top < bar) {
      box.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
    }
  }, [step, still])

  // Ending stops waiting if the screen closes.
  useEffect(
    () => () => {
      endWait.current?.abort()
    },
    [],
  )

  const projectId = item?.project_id ?? null
  const key = draftKey(projectId)

  return (
    <>
      <Framed
        title={`${STRATEGY_MEETING} · ${dayWords(meeting.meeting_on, today)}`}
        backHref={STRATEGY_MEETING_PATH}
        started={meeting.started_words}
        startedAt={meeting.started_at}
        progress={progressWords(discussed, items.length, meeting.actions.length)}
        end={
          canRun ? (
            <Button
              type="button"
              variant="outline"
              disabled={ending !== 'no'}
              onClick={() => {
                setAsking(true)
              }}
            >
              {END_MEETING}
            </Button>
          ) : undefined
        }
        agenda={
          <Agenda
            meeting={meeting}
            items={items}
            step={step}
            onGo={(to) => {
              move(to, null)
            }}
          />
        }
        soFar={<SoFar meeting={meeting} items={items} today={today} />}
      >
        <p role="status" className="sr-only">
          {arrived}
        </p>
        <div ref={stepBox} className="relative scroll-mt-24 overflow-x-clip">
          <AnimatePresence mode="popLayout" initial={false} custom={direction}>
            <StepView key={step} direction={direction}>
              {item ? (
                <>
                  <ProjectCard item={item} step={step} steps={meeting.steps} today={today} />
                  {canRun ? (
                    <AgreeCard
                      meeting={meeting}
                      item={item}
                      today={today}
                      talk={talk.available && !pinned ? talk : null}
                      canTalk={talk.available}
                      onTalk={toggleTalk}
                      draft={drafts[key] ?? ''}
                      onDraft={(text) => {
                        setDrafts((now) => ({ ...now, [key]: text }))
                      }}
                      onNote={(body) => {
                        outbox.addNote(body, projectId)
                      }}
                      pending={entries.filter(
                        (entry): entry is OutNote =>
                          entry.kind === 'note' && entry.projectId === projectId,
                      )}
                      offline={offline}
                      dismissed={dismissed}
                      onRemove={outbox.remove}
                      onDismiss={outbox.dismiss}
                      locked={ending !== 'no'}
                    />
                  ) : null}
                </>
              ) : (
                <LastActions last={meeting.last} today={today} />
              )}
            </StepView>
          </AnimatePresence>
        </div>
        <Foot
          step={step}
          steps={meeting.steps}
          nextName={nextName}
          canMark={canRun && item !== null}
          canRun={canRun}
          ending={ending}
          offline={offline}
          endBlocked={endBlocked}
          onPrevious={previous}
          onNext={next}
          onNothing={nothing}
          onEnd={() => {
            end(true)
          }}
          onKeepGoing={keepGoing}
        />
        {pinned && talkHere ? <TalkBar talk={talk} onToggle={toggleTalk} /> : null}
      </Framed>
      <LeaveDialog
        open={leaving}
        onOpenChange={setLeaving}
        onLeave={() => {
          void navigate(STRATEGY_MEETING_PATH)
        }}
      />
      <EndDialog
        open={asking}
        onOpenChange={setAsking}
        blocked={endBlocked}
        onEnd={() => {
          end(false)
        }}
      />
    </>
  )
}
