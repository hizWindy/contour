/**
 * Talk's button and what it hears (PLAN-V38 choices 24 and 25): "Talk", then "Listening… tap to
 * stop" with the mic's bars and the words as they come, then the words become a note.
 *
 * - **On a laptop** it sits in "What did we agree?", before the box to type in.
 * - **On a tablet and a phone** it is a large button pinned at the bottom (`TalkBar`), solid, with
 *   room kept above it so the page's last part never hides under it.
 * - **Listening is live,** so it takes the accent. The bars stay still with reduced motion. A
 *   screen reader hears "Listening… tap to stop" once, never each word.
 * - V does the same as a press (the screen's keys); the button says so to a screen reader.
 */
import { FrequencyBars } from '@/components/motion/frequency-bars'
import { Button } from '@/components/ui/button'
import { useBarRoom } from '@/lib/use-bar-room'
import { cn } from '@/lib/utils'
import { ICONS } from '../kit'
import type { Talk } from './use-talk'
import { GETTING_VOICE_READY, LISTENING, TALK, WRITING_IT_OUT } from './words'

function labelOf(talk: Talk): string {
  if (talk.phase === 'writing') return WRITING_IT_OUT
  if (talk.phase === 'listening') return talk.preparing ? GETTING_VOICE_READY : LISTENING
  return TALK
}

export interface TalkButtonProps {
  talk: Talk
  onToggle: () => void
  /** The pinned bar's: the whole width and taller. */
  big?: boolean
  disabled?: boolean
}

export function TalkButton({ talk, onToggle, big = false, disabled = false }: TalkButtonProps) {
  const live = talk.phase === 'listening'
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      data-slot="meeting-talk"
      data-live={live || undefined}
      aria-keyshortcuts="V"
      disabled={disabled || talk.phase === 'writing' || talk.phase === 'starting'}
      onClick={onToggle}
      onPointerEnter={talk.preload}
      onFocus={talk.preload}
      className={cn(
        big && 'h-14 w-full text-body touch:h-14',
        live && 'border-accent-strong bg-accent-soft text-accent-ink hover:bg-accent-soft',
      )}
    >
      <ICONS.talk aria-hidden="true" />
      {labelOf(talk)}
    </Button>
  )
}

/** The bars, the words heard so far, and why Talk stopped. Nothing while it is quiet. */
export function TalkLive({ talk, className }: { talk: Talk; className?: string }) {
  const live = talk.phase === 'listening'
  const shown = live || talk.phase === 'writing' || Boolean(talk.line)
  return (
    <>
      {/* Said once as Talk starts listening, never each word. Out of the flow, so no gap. */}
      <p role="status" className="sr-only">
        {live ? LISTENING : ''}
      </p>
      {shown ? (
        <div data-slot="meeting-talk-live" className={cn('flex flex-col gap-2', className)}>
          {live ? <FrequencyBars source={talk.bars} className="h-8 justify-start" /> : null}
          {talk.words ? (
            <p className="max-w-prose text-body text-pretty text-muted-foreground">{talk.words}</p>
          ) : null}
          {talk.line ? (
            <p className="text-caption text-pretty text-muted-foreground">{talk.line}</p>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

/** Talk pinned at the bottom of a tablet or a phone: solid, with its room kept above it. */
export function TalkBar({
  talk,
  onToggle,
  disabled,
}: {
  talk: Talk
  onToggle: () => void
  disabled?: boolean
}) {
  const room = useBarRoom()
  return (
    <>
      {/* The page's last part ends above the bar. */}
      <div aria-hidden="true" className="h-[var(--bottom-bar,7rem)] shrink-0" />
      <div
        ref={room}
        data-slot="meeting-talk-bar"
        className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-3 border-t bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6"
      >
        <TalkLive talk={talk} />
        <TalkButton talk={talk} onToggle={onToggle} big disabled={disabled} />
      </div>
    </>
  )
}
