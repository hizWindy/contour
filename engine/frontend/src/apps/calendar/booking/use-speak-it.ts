/**
 * What "Speak it" does on the booking form (PLAN-V41 T2-9, choice 25). Its look is `speak-it.tsx`,
 * and what was heard becomes changes to boxes in `speak.ts`.
 *
 * - **Who has it:** the people who may use the Assistant's command (the Call logs or the Meetings
 *   tick, never a Viewer), while it can read words. So there is no button that only says no, on the
 *   demo site neither.
 * - **Two ways to say it:** on a laptop the mic card that Log call uses. On a phone, and where voice
 *   is set to typing, a small box: a phone's keyboard has a mic of its own. A phone that is turned
 *   keeps the one it has, as the form does (T2-11).
 * - **The words go to the command step** with `is_booking`, so "call Jo on Tuesday" is a meeting and
 *   never a call log. They come with the company that the form holds, which helps to find a person.
 * - **It only fills boxes.** Nothing here can press "Book it", and while the words are read nobody
 *   can: the form is about to change. An answer that comes after the form was closed is dropped.
 * - **No words are lost.** When they can't be read, they come back in the small box, with why. Once
 *   the mic is heard after all, they go: they were said again. What was typed there stays.
 * - **What it says goes** once something is changed by hand, and so does a question about who, once
 *   the person or the company is.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isAbort, toApiProblem } from '@/api/client'
import { readCommand } from '@/api/hooks/assistant'
import { namesQueryOptions } from '@/api/hooks/assistant-names'
import { useCallNoteOptions, voiceToolOf } from '@/api/hooks/call-note-counts'
import type { AssistantCommand, VoiceToolKind } from '@/api/types'
import { cachedNames, fixNamesOf } from '@/apps/assistant/voice/names'
import { useCanWrite, useIsHidden } from '@/auth/can'
import type { Heard, NotHeard, Question } from './speak'
import {
  filledWords,
  notSent,
  NOT_UNDERSTOOD,
  NOTHING_FOR_IT,
  NOTHING_HEARD,
  SPEAKING_OFF,
  TOO_LONG,
  TOO_MANY,
  TOO_SLOW,
  WORKING,
} from './speak-words'
import type { BookingFields } from './start'

/** From the mic card, or from the small box. */
type Source = 'mic' | 'typed'

/** What the small box holds. */
interface Box {
  text: string
  /** The same without what the mic's failed reads gave back. Null: they gave back nothing. */
  own: string | null
}

const EMPTY_BOX: Box = { text: '', own: null }

/** Spoken words go after the ones the small box holds: neither is lost. */
function joined(before: string, words: string): string {
  return [before.trim(), words.trim()].filter(Boolean).join(' ')
}

/** As many letters as the command step reads at once (`COMMAND_MAX_CHARS`). */
export const SPOKEN_MAX = 2000

/** What stands beside the button. */
export interface SpeakLine {
  kind: 'working' | 'filled' | 'problem'
  words: string
  /** For a screen reader only: the question that the form shows under Who. */
  asks?: string
}

export interface SpeakIt {
  /** The mic card, or else the small box. */
  byMic: boolean
  onPhone: boolean
  tool: VoiceToolKind
  /** The words are being read. */
  reading: boolean
  line: SpeakLine | null
  question: Question | null
  /** The mic card, with the names that it listens for. Null: not opened yet. */
  mic: { open: boolean; names: readonly string[] } | null
  /** The small box is open, with what it holds. */
  typing: boolean
  text: string
  setText: (text: string) => void
  /** The names, ahead of the press. */
  warm: () => void
  listen: () => void
  /** The mic card is done, with these words. */
  heard: (text: string) => void
  /** "Type instead": what was said so far, maybe nothing, goes on in the small box. */
  typeInstead: (text: string) => void
  micClosed: () => void
  openBox: () => void
  closeBox: () => void
  /** Reads what the small box holds. */
  fillIn: () => void
  /** Something was changed by hand. */
  changed: (changes: Partial<BookingFields>) => void
  /** The question is over, with nobody picked. */
  settle: () => void
}

export interface SpeakItOptions {
  /** This form has a mic: a new meeting, on Calendar's own card. */
  on: boolean
  /** The form is in a phone's sheet. */
  onPhone: boolean
  /** The company that the form holds, as HubSpot's id. */
  companyKey: string | null
  /** The names that are on the form: the mic hears them best. */
  names: readonly (string | null | undefined)[]
  /** Puts an answer in the form, and says what it changed. Null: the form was sent already. */
  fill: (answer: AssistantCommand) => Heard | NotHeard | null
}

/** Why the words weren't read, with what to do. They are kept. */
function whyNot(error: unknown): string {
  const { status, code, title, detail, message } = toApiProblem(error)
  // The server's own lines for these speak of logging a call, or of the V key.
  if (code === 'assistant_off') return SPEAKING_OFF
  if (code === 'command_empty') return NOTHING_HEARD
  if (code === 'command_too_long') return TOO_LONG
  if (code === 'timeout') return TOO_SLOW
  if (status === 429) return TOO_MANY
  // Its own line says that the words are kept.
  if (code === 'claude_unavailable' && detail) return detail
  return status === 0 ? notSent(title) : message
}

/** The form's "Speak it", or null where it has none: for this person, or on this form. */
export function useSpeakIt({
  on,
  onPhone,
  companyKey,
  names,
  fill,
}: SpeakItOptions): SpeakIt | null {
  const client = useQueryClient()
  const allowed = useCanWrite('companies.call_logs', 'companies.meetings')
  const hidden = useIsHidden('assistant')
  const mayUse = on && allowed && !hidden
  const options = useCallNoteOptions(mayUse).data
  const tool = voiceToolOf(options)
  const byMic = !onPhone && tool !== 'typing'

  const [reading, setReading] = useState(false)
  const [line, setLine] = useState<SpeakLine | null>(null)
  const [question, setQuestion] = useState<Question | null>(null)
  const [mic, setMic] = useState<SpeakIt['mic']>(null)
  const [typing, setTyping] = useState(false)
  const [box, setBox] = useState(EMPTY_BOX)

  // The answer comes later: it is for the form as it is then, with the question it asks then.
  const newest = useRef({ companyKey, fill, question })
  useLayoutEffect(() => {
    newest.current = { companyKey, fill, question }
  })
  const request = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      request.current?.abort()
    },
    [],
  )

  if (!mayUse || options?.enabled !== true || !options.ai_enabled) return null

  /** The words come back in the small box, with why. The ones typed in it never left. */
  const giveBack = (words: string, source: Source, why: string): void => {
    if (source === 'mic') {
      setBox(({ text, own }) => ({ text: joined(text, words), own: own ?? text }))
    }
    setTyping(true)
    setLine({ kind: 'problem', words: why })
  }

  const show = (words: string, source: Source, heard: Heard | NotHeard): void => {
    if ('why' in heard) {
      giveBack(words, source, heard.why ?? NOT_UNDERSTOOD)
      return
    }
    if (source === 'typed') setBox(EMPTY_BOX)
    else if (!heard.empty) setBox(({ text, own }) => ({ text: own ?? text, own: null }))
    // One that was open stays, unless who or which company was said again.
    const open = heard.whoSaid ? heard.question : newest.current.question
    setQuestion(open)
    setLine({
      kind: 'filled',
      words: heard.empty ? NOTHING_FOR_IT : filledWords({ ...heard, question: open }),
      ...(open === null ? {} : { asks: open.words }),
    })
  }

  const read = async (said: string, source: Source): Promise<void> => {
    const words = said.trim()
    if (words === '') {
      setLine({ kind: 'problem', words: NOTHING_HEARD })
      return
    }
    if (words.length > SPOKEN_MAX) {
      giveBack(words, source, TOO_LONG)
      return
    }
    const asking = new AbortController()
    request.current = asking
    setTyping(false)
    setLine(null)
    setReading(true)
    const key = newest.current.companyKey
    try {
      const answer = await readCommand(
        {
          text: words,
          source,
          is_booking: true,
          ...(key === null ? {} : { on_page: { company_key: key } }),
        },
        asking.signal,
      )
      if (asking.signal.aborted) return
      const heard = newest.current.fill(answer)
      if (heard !== null) show(words, source, heard)
    } catch (error) {
      if (asking.signal.aborted || isAbort(error)) return
      giveBack(words, source, whyNot(error))
    }
    setReading(false)
  }

  return {
    byMic,
    onPhone,
    tool,
    reading,
    line: reading ? { kind: 'working', words: WORKING } : line,
    question,
    mic,
    typing,
    text: box.text,
    setText: (text) => {
      setBox({ text, own: null })
    },
    warm: () => {
      if (byMic) void client.prefetchQuery(namesQueryOptions(companyKey))
    },
    listen: () => {
      // The ones on the form, and the ones it asks about: the likeliest words of all.
      const asked = question?.options.map(({ name }) => name) ?? []
      const shown = [...names, ...asked].flatMap((name) => (name?.trim() ? [name.trim()] : []))
      setMic({ open: true, names: fixNamesOf(shown, cachedNames(client, companyKey)) })
    },
    heard: (said) => {
      void read(said, 'mic')
    },
    typeInstead: (said) => {
      setBox(({ text, own }) => ({
        text: joined(text, said),
        own: own === null ? null : joined(own, said),
      }))
      setLine(null)
      setTyping(true)
    },
    micClosed: () => {
      setMic((now) => (now === null ? null : { ...now, open: false }))
    },
    openBox: () => {
      setLine(null)
      setTyping(true)
    },
    closeBox: () => {
      setLine(null)
      setTyping(false)
    },
    fillIn: () => {
      void read(box.text, 'typed')
    },
    changed: (changes) => {
      setLine(null)
      if ('companyId' in changes || 'contactId' in changes || 'who' in changes) setQuestion(null)
    },
    settle: () => {
      setLine(null)
      setQuestion(null)
    },
  }
}
