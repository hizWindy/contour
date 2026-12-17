/**
 * Talk (PLAN-V38 choices 24 and 25): press Talk, or V, and say what was agreed; press it again,
 * or V, and the words become a note, as if typed. Esc stops it and puts what it heard in the box,
 * to finish or clear: nothing said is lost.
 *
 * - **The app's own mic** (`./talk-mic.ts`, loaded late): the voice tool the Admin picked
 *   (`voice_tool`), its check, its clean sound and its name fix, here with the team's names and
 *   the projects' companies. With the tool set to typing there is no Talk at all.
 * - **Listening shows at once:** the words count from the first one, so "Listening… tap to stop"
 *   shows while the mic's check still runs. A stop during the check keeps what was heard.
 * - **A mic that hears nothing** says so and keeps listening: a voice mends it. Any other problem
 *   stops Talk with the mic's own words for it, and what was heard goes in the box to finish.
 * - **Never longer than 2 minutes** (TBC): then it stops by itself, and the words are saved.
 * - **The mic is let go** the moment Talk stops, and when the screen closes.
 *
 * Each turn listens to its own session, so what the mic does arrives as it happens, not a render
 * later. Plain state for the screen: it draws the button, the bars and the words.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { MicSnapshot } from '@/apps/companies/call-notes/mic/session'
import type { VoiceToolKind } from '@/apps/companies/call-notes/mic/voice-tool'
import type { BarSource } from '@/components/motion/bar-levels'
import { NOTHING_HEARD, TALK_STOPPED, TOOL_DIDNT_LOAD } from './words'

const loadMic = () => import('./talk-mic')
type MicModule = Awaited<ReturnType<typeof loadMic>>
type Session = InstanceType<MicModule['MicSession']>

/** The longest turn, then Talk stops by itself. TBC. */
export const TALK_MAX_MS = 120_000

export type TalkPhase = 'idle' | 'starting' | 'listening' | 'writing'

export interface Talk {
  /** False with the voice tool set to typing: there is no Talk. */
  available: boolean
  phase: TalkPhase
  /** The model on the device is getting ready, before the mic opens. */
  preparing: boolean
  /** The words heard so far, while it listens. */
  words: string
  /** The mic's sound, for the bars. */
  bars: BarSource | null
  /** A line under Talk: why it stopped, or that the mic hears nothing, in the mic's own words. */
  line: string | null
  /** Start, or stop and save. `tag` comes back with the words: the project it was started on. */
  toggle: (tag: string | null) => void
  /** Esc: stop, and put what was heard in the box instead of saving it. */
  cancel: () => void
  /** Starts the mic's download ahead of the press. */
  preload: () => void
}

export interface TalkOptions {
  tool: VoiceToolKind
  /** The team's and the companies' names, for the name fix. */
  names: readonly string[]
  /** The words said, and the tag Talk was started with. */
  onSaid: (text: string, tag: string | null) => void
  /** What was heard before the mic stopped: the screen puts it in the box to finish. */
  onCut: (text: string, tag: string | null) => void
}

/** One press of Talk, from the mic opening to its words. */
interface Turn {
  session: Session
  mic: MicModule
  tag: string | null
  /** Talk stopped itself at its longest turn: the line says so once the words are saved. */
  timedOut: boolean
  timer: number
  unsubscribe: () => void
}

function noSubscribe(): () => void {
  return () => undefined
}

function noSnapshot(): null {
  return null
}

export function useTalk({ tool, names, onSaid, onCut }: TalkOptions): Talk {
  const available = tool !== 'typing'
  const [session, setSession] = useState<Session | null>(null)
  const [starting, setStarting] = useState(false)
  const [line, setLine] = useState<string | null>(null)
  const turnRef = useRef<Turn | null>(null)
  const mounted = useRef(true)
  const latest = useRef({ names, onSaid, onCut })
  useEffect(() => {
    latest.current = { names, onSaid, onCut }
  }, [names, onSaid, onCut])

  const snapshot = useSyncExternalStore<MicSnapshot | null>(
    session ? session.subscribe : noSubscribe,
    session ? session.getSnapshot : noSnapshot,
  )

  /** Lets the mic go, and hands the words on. */
  const end = useCallback((how: 'said' | 'cut' | 'cancel', why: string | null = null) => {
    const turn = turnRef.current
    if (!turn) return
    turnRef.current = null
    turn.unsubscribe()
    window.clearTimeout(turn.timer)
    const text = turn.session.text().trim()
    turn.session.close()
    setSession(null)
    if (how === 'cancel') {
      setLine(null)
      if (text) latest.current.onCut(text, turn.tag)
      return
    }
    if (!text) {
      setLine(why ?? NOTHING_HEARD)
      return
    }
    setLine(why ?? (turn.timedOut ? TALK_STOPPED : null))
    if (how === 'said') latest.current.onSaid(text, turn.tag)
    else latest.current.onCut(text, turn.tag)
  }, [])

  /** The session's own ends, as they happen: the words written out, or a problem. */
  const follow = useCallback(
    (turn: Turn) => () => {
      if (turnRef.current !== turn) return
      const now = turn.session.getSnapshot()
      if (now.phase === 'done') {
        end('said')
      } else if (now.phase === 'failed') {
        const words = now.problem ? turn.mic.problemWords(now.problem) : null
        // A mic that hears nothing stays open: a voice carries the check on.
        if (now.problem === 'silent') setLine(words)
        else end('cut', words)
      } else if (now.phase === 'listening') {
        setLine(null)
      }
    },
    [end],
  )

  // The screen closes: the mic is let go.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      const turn = turnRef.current
      turnRef.current = null
      if (turn) {
        turn.unsubscribe()
        window.clearTimeout(turn.timer)
        turn.session.close()
      }
    }
  }, [])

  const preload = useCallback(() => {
    if (available) void loadMic().catch(() => undefined)
  }, [available])

  const toggle = useCallback(
    (startedOn: string | null) => {
      if (!available || starting) return
      const turn = turnRef.current
      if (turn) {
        const phase = turn.session.getSnapshot().phase
        if (phase === 'listening') turn.session.finish()
        // Still checking, or the mic hears nothing: keep what was heard.
        else if (phase === 'checking' || phase === 'failed') end('said')
        return
      }
      setLine(null)
      setStarting(true)
      loadMic()
        .then((module) => {
          if (!mounted.current) return
          const opened = new module.MicSession({ mode: 'note', tool, names: latest.current.names })
          const next: Turn = {
            session: opened,
            mic: module,
            tag: startedOn,
            timedOut: false,
            timer: 0,
            unsubscribe: () => undefined,
          }
          next.unsubscribe = opened.subscribe(follow(next))
          // Never longer than its longest turn.
          next.timer = window.setTimeout(() => {
            if (turnRef.current !== next) return
            next.timedOut = true
            if (opened.getSnapshot().phase === 'listening') opened.finish()
            else end('said')
          }, TALK_MAX_MS)
          turnRef.current = next
          setSession(opened)
          setStarting(false)
          opened.start()
        })
        .catch(() => {
          if (!mounted.current) return
          setStarting(false)
          setLine(TOOL_DIDNT_LOAD)
        })
    },
    [available, starting, tool, end, follow],
  )

  const cancel = useCallback(() => {
    end('cancel')
  }, [end])

  const phase: TalkPhase = starting
    ? 'starting'
    : !snapshot
      ? 'idle'
      : snapshot.phase === 'writing'
        ? 'writing'
        : 'listening'
  const words = snapshot ? [...snapshot.chunks, snapshot.hearing].filter(Boolean).join(' ') : ''
  return {
    available,
    phase,
    preparing: Boolean(snapshot?.preparing),
    words,
    bars: snapshot?.bars ?? null,
    line,
    toggle,
    cancel,
    preload,
  }
}
