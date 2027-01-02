/**
 * "Speak it" on the booking form (PLAN-V41 T2-9, choice 25): what the Assistant's command step
 * heard, as changes to the form's boxes. Plain functions, so each spoken line is a row of a table
 * (`speak.test.ts`).
 *
 * - **A part that wasn't said keeps its box.** The day and the time are two parts, so with only one
 *   said the other stays as the form shows it (`when.ts`).
 * - **Another company clears who was picked,** as they belong to the one before it. A company that
 *   was said and isn't found, or may be one of several, clears both: "Jo" is never looked up at the
 *   company that the form held until then.
 * - **Where is one part:** the place, its words and the platform change together. The place that is
 *   picked already, said with nothing more, changes nothing: an address that was typed stays, unless
 *   another company is said with it.
 * - **Nothing is lost.** What was heard and has no box of its own goes under what "What it's about"
 *   holds. Nobody has read those words yet, so "Add it to the invite" goes off as they are added.
 * - **Nothing here sends.** These are changes to boxes. "Book it" is pressed by hand.
 */
import type { AssistantCommand, Schemas } from '@/api/types'
import { noSuchCompany, whichOne } from './speak-words'
import { aboutWith, hubspotIdOf, type BookingFields, type PastedPlatform } from './start'
import { newWhen, type ReadWhen } from './when'

type AssistantBooking = Schemas['AssistantBooking']

/** The parts that were filled in, in the form's own order. */
export type Filled = 'who' | 'company' | 'when' | 'length' | 'where' | 'about'

/** One person, or one company, that may be the one that was said. */
export interface Option {
  id: string
  name: string
  /** What tells it apart, like a job title and a company. */
  detail: string | null
  /** What picking it puts in the form. */
  changes: Partial<BookingFields>
}

/** "Which Jo?": who, or which company, the form can't tell by itself. */
export interface Question {
  about: 'person' | 'company'
  words: string
  /** At most three. None: nobody, or no company, was found by that name. */
  options: readonly Option[]
}

export interface Heard {
  changes: Partial<BookingFields>
  filled: readonly Filled[]
  /** A person or a company was said, so an older question about them is over. */
  whoSaid: boolean
  question: Question | null
  /** Words with no box of their own are in "What it's about", and its end when that was full. */
  rest: boolean
  cut: boolean
  /** "Add it to the invite" was on, and is off now. */
  unshared: boolean
  /** The server's line when it isn't a question, like "Pick the time." */
  note: string | null
  /** The platform that waits for its link now. */
  needsLink: PastedPlatform | null
  /** There was nothing in it for the form. */
  empty: boolean
}

/** Nothing can be filled in: the words made no sense, or this person can't book now. */
export interface NotHeard {
  why: string | null
}

const words = (text: string | null | undefined): string | null => text?.trim() || null

type Part = Pick<Heard, 'changes' | 'filled'>
const NOTHING: Part = { changes: {}, filled: [] }

function personOptions({ person }: AssistantCommand): Option[] {
  return (person?.choices ?? []).map((one) => {
    // Found at another company than the form's, they bring it.
    const companyId = hubspotIdOf(one.company_key)
    const company = companyId === null ? {} : { companyId, companyName: words(one.company_name) }
    return {
      id: one.id,
      name: one.name,
      detail: [words(one.title), words(one.company_name)].filter(Boolean).join(' · ') || null,
      changes: { ...company, contactId: one.id, who: null },
    }
  })
}

function companyOptions({ company }: AssistantCommand): Option[] {
  return (company?.choices ?? []).flatMap((one) => {
    // A lead isn't in HubSpot yet, so a meeting can't be linked to it.
    const companyId = hubspotIdOf(one.key)
    if (companyId === null) return []
    const where = [words(one.industry), words(one.city)].filter(Boolean).join(' · ')
    return {
      id: one.key,
      name: one.name,
      detail: words(one.detail) ?? (where || null),
      changes: { companyId, companyName: one.name, contactId: null },
    }
  })
}

function whoHeard(
  answer: AssistantCommand,
  booking: AssistantBooking,
  now: BookingFields,
): Part & Pick<Heard, 'whoSaid' | 'question'> {
  const said = words(answer.company?.heard)
  const companyId = hubspotIdOf(booking.company_id)
  const contactId = hubspotIdOf(booking.contact_id)
  const who = contactId === null ? words(booking.who) : null
  const lost = said !== null && companyId === null
  const changes: Partial<BookingFields> = {}
  if (lost || (companyId !== null && companyId !== now.companyId)) {
    const companyName = companyId === null ? null : (words(answer.company?.found?.name) ?? said)
    Object.assign(changes, { companyId, companyName, contactId: null, who: null })
  }
  if (contactId !== null || who !== null) Object.assign(changes, { contactId, who })
  const asks = words(answer.unsure)
  const companies = lost ? companyOptions(answer) : []
  // The server offers to add a company that is nowhere in HubSpot. The form can't do that.
  const nowhere = companies.length === 0 && !answer.company?.found
  return {
    changes,
    filled: contactId !== null ? ['who'] : companyId !== null ? ['company'] : [],
    whoSaid: said !== null || companyId !== null || contactId !== null || who !== null,
    // The company comes first: its people are looked up once it is known.
    question: lost
      ? {
          about: 'company',
          words: nowhere ? noSuchCompany(said) : (asks ?? whichOne(said)),
          options: companies,
        }
      : who !== null
        ? { about: 'person', words: asks ?? whichOne(who), options: personOptions(answer) }
        : null,
  }
}

function whenHeard(booking: AssistantBooking, now: BookingFields, read: ReadWhen): Part {
  const { day, time, minutes } = booking
  const timed = day !== null || time !== null
  if (!timed && minutes === null) return NOTHING
  return {
    changes: {
      ...(timed ? newWhen(day, time, now, read) : {}),
      ...(minutes === null ? {} : { minutes }),
    },
    filled: [timed ? 'when' : 'length'],
  }
}

function whereHeard(booking: AssistantBooking, now: BookingFields, moved: boolean): Part {
  const { place_kind: placeKind } = booking
  const place = words(booking.place)
  const onlineWith = booking.online_with ?? null
  if (placeKind === null) return NOTHING
  // "Online", said of a meeting that is online, or "at their office" of one that is there. With no
  // place picked it is at their office (`where.ts`). Another company's office (`moved`) isn't there.
  const there = placeKind === (now.placeKind ?? 'their_office')
  const stays = there && !(moved && placeKind === 'their_office')
  const filled = ['where'] as const
  if (stays && place === null && onlineWith === null) {
    return { changes: now.placeKind === null ? { placeKind } : {}, filled }
  }
  return { changes: { placeKind, place, onlineWith }, filled }
}

/** The platform that is picked and waits for the link to paste. */
function waitsForLink({ placeKind, onlineWith, links }: BookingFields): PastedPlatform | null {
  if (placeKind !== 'online' || onlineWith === null || onlineWith === 'teams') return null
  return words(links[onlineWith]) === null ? onlineWith : null
}

/**
 * What an answer to the form's "Speak it" changes. `now`: the form as it is when the answer comes,
 * so what was typed meanwhile counts. `read`: the time that the server last read from it.
 */
export function hear(
  answer: AssistantCommand,
  now: BookingFields,
  read: ReadWhen,
): Heard | NotHeard {
  const booking = answer.booking ?? null
  // The server's line for unclear words asks what to do, and for which company. This is a booking.
  if (answer.action === 'unclear') return { why: null }
  if (booking === null) return { why: words(answer.unsure) }
  if (booking.state !== 'connected') return { why: words(answer.read_back) }
  const who = whoHeard(answer, booking, now)
  const when = whenHeard(booking, now, read)
  const where = whereHeard(booking, now, 'companyId' in who.changes)
  const said = words(booking.about)
  const rest = words(booking.unplaced)
  const { about, cut } = aboutWith(now.about, said, rest)
  // Nobody has read the new words yet, so they don't go to the client by themselves.
  const unshared = (said !== null || rest !== null) && about !== now.about && now.aboutInInvite
  const changes: Partial<BookingFields> = {
    ...who.changes,
    ...when.changes,
    ...where.changes,
    ...(said === null && rest === null ? {} : { about }),
    ...(unshared ? { aboutInInvite: false } : {}),
  }
  const filled = [...who.filled, ...when.filled, ...where.filled]
  if (said !== null) filled.push('about')
  const note = who.question === null ? words(answer.unsure) : null
  return {
    changes,
    filled,
    whoSaid: who.whoSaid,
    question: who.question,
    rest: rest !== null,
    cut: cut && 'about' in changes,
    unshared,
    note,
    needsLink: waitsForLink({ ...now, ...changes }),
    empty: filled.length === 0 && rest === null && who.question === null && note === null,
  }
}
