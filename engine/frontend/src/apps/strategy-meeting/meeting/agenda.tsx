/**
 * The agenda (PLAN-V38 choice 24, the prototype's left column): "Last meeting's actions" first,
 * then "Talk about these first", then each section, as the meeting's `groups` say. Each line is a
 * tick, the name and the value; the line on screen is selected (`aria-current="step"`).
 *
 * - **A tick in words too:** a project discussed has the check and "Discussed:" for a screen
 *   reader, one with nothing to discuss its own mark and words, and one still to talk about an
 *   empty circle. The two marks are named once above the list, so each has its word on screen
 *   too (DESIGN.md "Every status has an icon and a word"; TBC). The marks this screen sent and the
 *   server hasn't answered yet count already.
 * - **A line moves the screen** to its step, with no mark: only Next marks a project discussed.
 * - **Under 1280px** it sits in the top bar's panel, and a line closes the panel too. It reads the
 *   width as it draws, and doesn't follow it (`inPanelNow`).
 */
import { useId, type ReactNode } from 'react'
import { SheetClose } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { ICONS, SECTION_TONES, SectionMark, WIDE } from '../kit'
import type { Meeting, MeetingGroup, MeetingItem } from './api'
import { shortAud } from './cents'
import { nameOf } from './items'
import { MEETING_MARKS } from './marks'
import { DISCUSSED, LAST_ACTIONS, NOTHING_TO_DISCUSS, openWords } from './words'

type LineState = 'discussed' | 'nothing' | 'not-yet' | 'none'

function stateOf(item: MeetingItem): LineState {
  if (item.discussed) return 'discussed'
  if (item.nothing_to_discuss) return 'nothing'
  return 'not-yet'
}

function LineMark({ state }: { state: LineState }) {
  if (state === 'discussed') {
    return (
      <>
        <MEETING_MARKS.done aria-hidden="true" className="size-4 shrink-0 text-pass-ink" />
        <span className="sr-only">{`${DISCUSSED}:`}</span>
      </>
    )
  }
  if (state === 'nothing') {
    return (
      <>
        <MEETING_MARKS.nothingToDiscuss
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span className="sr-only">{`${NOTHING_TO_DISCUSS}:`}</span>
      </>
    )
  }
  if (state === 'not-yet') {
    return (
      <MEETING_MARKS.notYet aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    )
  }
  return <ICONS.actions aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
}

/**
 * Whether the agenda is in the top bar's panel: under 1280px. Read as it draws, not followed. The
 * frame decides where the agenda goes, and draws it again when the window crosses 1280px. An agenda
 * that followed the width itself drew first, still in the page's column, with a panel's lines, and
 * broke the page: a line's close needs the panel.
 */
function inPanelNow(): boolean {
  return !window.matchMedia(WIDE).matches
}

interface LineProps {
  step: number
  current: boolean
  name: string
  value: string | null
  state: LineState
  inPanel: boolean
  onGo: (step: number) => void
}

function AgendaLine({ step, current, name, value, state, inPanel, onGo }: LineProps) {
  const line = (
    <button
      type="button"
      aria-current={current ? 'step' : undefined}
      data-step={step}
      onClick={() => {
        onGo(step)
      }}
      className={cn(
        'flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-ui transition-colors duration-150 touch:min-h-11',
        current
          ? 'bg-selected text-selected-foreground shadow-[inset_3px_0_0_var(--primary)]'
          : 'hover:bg-muted',
      )}
    >
      <LineMark state={state} />
      {/* The spaces keep the words apart for a screen reader; a flex row doesn't draw them. */}{' '}
      <span className="min-w-0 flex-1 text-pretty break-words">{name}</span>
      {value ? (
        <>
          {' '}
          <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{value}</span>
        </>
      ) : null}
    </button>
  )
  return inPanel ? <SheetClose asChild>{line}</SheetClose> : line
}

function AgendaGroup({ group, children }: { group: MeetingGroup; children: ReactNode }) {
  const id = useId()
  // A section's colour mark; the two groups of the meeting's own have an icon instead.
  const tone = group.key === 'last' || group.key === 'first' ? null : SECTION_TONES[group.key]
  const Icon = group.key === 'first' ? ICONS.talkFirst : null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h3
        id={id}
        className="flex items-center gap-2 px-2 text-caption font-semibold text-muted-foreground"
      >
        {tone ? <SectionMark tone={tone} /> : null}
        {Icon ? <Icon aria-hidden="true" className="size-3.5 shrink-0" /> : null}
        {group.title}
      </h3>
      <ol className="flex flex-col gap-0.5">{children}</ol>
    </section>
  )
}

export interface AgendaProps {
  meeting: Meeting
  /** The projects, with the marks this screen sent counted already. */
  items: readonly MeetingItem[]
  step: number
  onGo: (step: number) => void
}

export function Agenda({ meeting, items, step, onGo }: AgendaProps) {
  // In the wide layout the agenda is a column of the page; under it, the top bar's panel.
  const inPanel = inPanelNow()
  const open = meeting.last.actions.filter((action) => action.status === 'open').length
  return (
    <div data-slot="meeting-agenda" className="flex flex-col gap-3">
      {/* Each line says its mark to a screen reader itself, so this is for the eye only. */}
      <p
        aria-hidden="true"
        className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 text-caption text-muted-foreground"
      >
        <span className="flex items-center gap-1.5">
          <MEETING_MARKS.done aria-hidden="true" className="size-3.5 shrink-0 text-pass-ink" />
          {DISCUSSED}
        </span>
        <span className="flex items-center gap-1.5">
          <MEETING_MARKS.nothingToDiscuss aria-hidden="true" className="size-3.5 shrink-0" />
          {NOTHING_TO_DISCUSS}
        </span>
      </p>
      {meeting.groups.map((group) => (
        <AgendaGroup key={group.key} group={group}>
          {group.key === 'last' ? (
            <li>
              <AgendaLine
                step={0}
                current={step === 0}
                name={LAST_ACTIONS}
                value={openWords(open, meeting.last.total)}
                state="none"
                inPanel={inPanel}
                onGo={onGo}
              />
            </li>
          ) : (
            items
              .filter(
                (item) =>
                  item.step >= group.first_step && item.step < group.first_step + group.count,
              )
              .map((item) => (
                <li key={item.step}>
                  <AgendaLine
                    step={item.step}
                    current={step === item.step}
                    name={nameOf(item)}
                    value={item.amount_cents === null ? null : shortAud(item.amount_cents)}
                    state={stateOf(item)}
                    inPanel={inPanel}
                    onGo={onGo}
                  />
                </li>
              ))
          )}
        </AgendaGroup>
      ))}
    </div>
  )
}
