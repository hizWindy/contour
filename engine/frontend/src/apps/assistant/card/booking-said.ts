/**
 * What the Assistant's meeting card reads with no AI (PLAN-V35 T6-4): which commands are its own,
 * "keep it" said to a cancel, a length, a place and a platform (PLAN-V41 T2-9) as said, a meeting
 * named among the choices, and what Calendar's booking card starts from. No React here, so the
 * review card can ask "is this a meeting's command?" without loading the card itself
 * (`booking.tsx`).
 */
import type { OnlineWith, PlaceKind } from '@/api/hooks/bookings'
import type { AssistantCommand } from '@/api/types'
import { aboutWith, type BookingStart } from '@/apps/calendar/booking/start'
import type { MeetingAction, MeetingHit } from './booking-words'

const MEETING_ACTIONS: ReadonlySet<AssistantCommand['action']> = new Set([
  'book_meeting',
  'move_meeting',
  'cancel_meeting',
])

/** A command this card is for. */
export function isMeetingAction(action: AssistantCommand['action']): action is MeetingAction {
  return MEETING_ACTIONS.has(action)
}

/**
 * The card's boxes, as the command step names them in a change said to it. A move has no "What it's
 * about": it never sends the invite again.
 */
export function boxesOf(action: MeetingAction): string[] {
  if (action === 'cancel_meeting') return []
  const boxes = ['day', 'time', 'length', 'place', 'platform']
  return action === 'book_meeting' ? [...boxes, 'about'] : boxes
}

export function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** "Keep it", said to a card that cancels a meeting. */
const KEEP_WORDS: ReadonlySet<string> = new Set([
  'keep it',
  'keep the meeting',
  'keep that',
  'leave it',
  'leave it booked',
  'dont cancel',
  'dont cancel it',
  'never mind',
  'no',
])

export function keepsIt(words: string): boolean {
  return KEEP_WORDS.has(plain(words))
}

/** A length as said: "30", "45 minutes", "half an hour", "an hour", "2 hours". Null: not one. */
export function minutesSaid(value: string): number | null {
  const text = plain(value)
  if (/\bhalf (an )?hour\b/.test(text) && !/\band a half\b/.test(text)) return 30
  const number = /\d+(?:[.,]\d+)?/.exec(value)
  let minutes: number | null = null
  if (number) {
    const count = Number(number[0].replace(',', '.'))
    minutes = /\b(hours?|hrs?)\b/.test(text) ? count * 60 : count
  } else if (/\b(an|one) hour\b/.test(text)) {
    minutes = /\band a half\b/.test(text) ? 90 : 60
  } else if (/\btwo hours\b/.test(text)) {
    minutes = 120
  }
  if (minutes === null || !Number.isFinite(minutes)) return null
  const whole = Math.round(minutes)
  // As the server takes a length: 15 minutes to 8 hours.
  return whole >= 15 && whole <= 480 ? whole : null
}

const PLATFORMS: readonly [OnlineWith, RegExp][] = [
  ['teams', /\bteams\b/],
  ['zoom', /\bzoom\b/],
  // "Meet" alone is the platform. In more words it is mostly the verb ("meet them there").
  ['meet', /\bgoogle meet\b|^(on |in )?meet$/],
]
/** "Google Meet, not Teams": the one that isn't wanted. */
const NOT_THAT =
  /\b(not|instead of|rather than) (on )?(microsoft )?(teams|zoom|google meet|meet)\b/g

/** The platform as said, the first one when there are more. Null: none of the three. */
export function platformSaid(value: string): OnlineWith | null {
  const text = plain(value).replace(NOT_THAT, ' ').trim()
  const named = PLATFORMS.map(([platform, name]) => ({ platform, at: text.search(name) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at)
  return named[0]?.platform ?? null
}

/** Where it is, as the card's boxes. With no platform in it, the card keeps the one it has. */
interface WhereSaid {
  placeKind: PlaceKind
  place: string | null
  onlineWith?: OnlineWith
}

/** On one of the three platforms: an online meeting. */
export function onPlatform(onlineWith: OnlineWith): WhereSaid {
  return { placeKind: 'online', place: null, onlineWith }
}

/** A place as said: one of the card's four kinds, with the words themselves for somewhere else. */
export function placeSaid(value: string): WhereSaid | null {
  const text = plain(value)
  if (text === '') return null
  const platform = platformSaid(value)
  if (platform !== null) return onPlatform(platform)
  if (/\b(online|video|virtual|remote)\b/.test(text)) return { placeKind: 'online', place: null }
  if (/\b(our|my|contours?) (office|place|showroom)\b/.test(text)) {
    return { placeKind: 'our_office', place: null }
  }
  if (/\b(their|his|her|the clients?) (office|place|site)\b/.test(text)) {
    return { placeKind: 'their_office', place: null }
  }
  return { placeKind: 'other', place: value.trim() }
}

/** The one choice whose company, person or title the words name, or null. */
export function hitNamed(words: string, choices: readonly MeetingHit[]): MeetingHit | null {
  const said = plain(words)
  if (said === '') return null
  const named = choices.filter((hit) =>
    [hit.company_name, hit.contact_name, hit.title].some((name) => {
      const text = plain(name ?? '')
      return text !== '' && said.includes(text)
    }),
  )
  return named.length === 1 ? (named[0] ?? null) : null
}

/** What Calendar's card starts from: only what the words gave. The draft fills the rest. */
export function startOf(command: AssistantCommand, hit: MeetingHit | null): BookingStart {
  const booking = command.booking
  const when = {
    startsAt: booking?.starts_at ?? null,
    day: booking?.day ?? null,
    time: booking?.time ?? null,
    minutes: booking?.minutes ?? null,
    placeKind: booking?.place_kind ?? null,
    place: booking?.place ?? null,
    onlineWith: booking?.online_with ?? null,
  }
  if (command.action === 'move_meeting' && hit) {
    // Its people, its title and what wasn't said stay the booking's own.
    return { source: 'assistant', bookingId: hit.id, companyName: hit.company_name, ...when }
  }
  return {
    source: 'assistant',
    companyId: booking?.company_id ?? null,
    companyName: command.company?.found?.name ?? null,
    contactId: booking?.contact_id ?? null,
    who: booking?.who ?? null,
    ...when,
    // With what was heard and has no box of its own, so no word is lost.
    about: aboutWith(null, booking?.about, booking?.unplaced).about,
  }
}
