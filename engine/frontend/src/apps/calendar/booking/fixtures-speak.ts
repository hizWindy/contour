/**
 * What is said to the booking form in the tests (PLAN-V41 T2-9): 22 spoken lines, what the command
 * step answers to each (the same lines as the backend's `test_assistant_speak_it.py`), and the
 * boxes that each one changes in a form that was filled in by hand.
 *
 * It is Tuesday 8 December 2026, 10:15 am in Melbourne. Made-up names and places only.
 */
import type { BookingDraft, BookingDraftIn, BookingGuest } from '@/api/hooks/bookings'
import type { AssistantCommand, Schemas } from '@/api/types'
import { command } from '@/apps/assistant/card/fixtures'
import { MELBOURNE } from '../fixtures'
import { COMPANY, draftFor, inMelbourne, JO, SAM } from './fixtures'
import { fieldsFrom, type BookingFields } from './start'

type Said = Partial<Schemas['AssistantBooking']>

export const LOGISTICS = { id: '9002', name: 'Sample Logistics' }
/** The other Jo at Northwind. */
export const JO_NORTH: BookingGuest = {
  id: '7011',
  name: 'Jo North',
  job_title: 'Finance Lead',
  email: 'jo.north@northwind.example',
  has_email: true,
}
export const PRIYA: BookingGuest = {
  id: '7010',
  name: 'Priya Sample',
  job_title: 'Operations Lead',
  email: 'priya.sample@logistics.example',
  has_email: true,
}

/** The server's own lines. */
export const ONLY_FILLS =
  'Speaking only fills in the form. Press Book it to send the invite, or Cancel to close it.'
export const PICK_THE_TIME = 'Pick the time.'
export const PICK_THE_DAY = 'Pick the day: only a month or a year was said.'

// --- The command step's answers --------------------------------------------------------------------

const hit = ({ id, name }: { id: string; name: string }) => ({
  key: id,
  name,
  city: 'Melbourne',
  industry: 'Freight',
  source: 'hubspot' as const,
})

/** A company that was said, and is found. */
export function atCompany(company: { id: string; name: string }): AssistantCommand['company'] {
  return { found: hit(company), choices: [], from_page: false, heard: company.name }
}

/** A person who was said, and is found. */
export function withPerson({ id, name, job_title }: BookingGuest): AssistantCommand['person'] {
  return { found: { id, name, title: job_title }, choices: [], heard: name }
}

/** People one of whom may have been meant. */
export function whichPerson(
  heard: string,
  people: readonly BookingGuest[],
  company: { id: string; name: string } | null = null,
): AssistantCommand['person'] {
  return {
    found: null,
    heard,
    choices: people.map(({ id, name, job_title }) => ({
      id,
      name,
      title: job_title,
      ...(company === null ? {} : { company_key: company.id, company_name: company.name }),
    })),
  }
}

/** What the command step answers to the form: only what was said has a value. */
export function spoken(said: Said, change: Partial<AssistantCommand> = {}): AssistantCommand {
  const { day = null, time = null } = said
  return command({
    action: 'book_meeting',
    read_back: 'Fill in the booking form.',
    booking: {
      state: 'connected',
      company_id: null,
      contact_id: null,
      who: null,
      day,
      day_words: '',
      time,
      time_words: '',
      starts_at: day !== null && time !== null ? inMelbourne(day, time) : null,
      time_zone: MELBOURNE,
      minutes: null,
      place_kind: null,
      place: null,
      online_with: null,
      about: null,
      unplaced: null,
      found: null,
      choices: [],
      ...said,
    },
    ...change,
  })
}

/** Jo Sample at Northwind, both said and both found. */
const JO_THERE = { company: atCompany(COMPANY), person: withPerson(JO) }
const JO_IDS = { company_id: COMPANY.id, contact_id: JO.id }

// --- The form, and the lines ----------------------------------------------------------------------

/** What the form holds under "What it's about". */
const KEPT = 'The plan for level 3.'

/**
 * The form before each line, filled in by hand: Sam at Northwind, Friday 18 December at 11:00, for
 * an hour and a half, at a street, with a title, and words that the client may see.
 */
export const BY_HAND: BookingFields = {
  ...fieldsFrom({
    source: 'calendar',
    companyId: COMPANY.id,
    companyName: COMPANY.name,
    contactId: SAM.id,
    day: '2026-12-18',
    time: '11:00',
    minutes: 90,
    placeKind: 'other',
    place: '1 Sample Road, Richmond',
    about: KEPT,
  }),
  aboutInInvite: true,
  title: 'Coffee with Sam',
  logToHubspot: false,
}

export interface SpokenLine {
  words: string
  answer: AssistantCommand
  /** The boxes it changes, with what they hold then. Every other box keeps what it held. */
  after: Partial<BookingFields>
  /** What the form says. */
  says: string
  /** What it asks, when it isn't sure who was meant. */
  asks?: string
}

const ONLINE = { placeKind: 'online', place: null } as const

export const SPOKEN: readonly SpokenLine[] = [
  {
    words: 'Book Jo Sample at Northwind on Tuesday at 10 on Teams, about the test fit',
    answer: spoken(
      {
        ...JO_IDS,
        day: '2026-12-15',
        day_words: 'Tuesday',
        time: '10:00',
        time_words: 'at 10',
        place_kind: 'online',
        online_with: 'teams',
        about: 'The test fit',
      },
      JO_THERE,
    ),
    after: {
      contactId: JO.id,
      day: '2026-12-15',
      time: '10:00',
      ...ONLINE,
      onlineWith: 'teams',
      about: 'The test fit',
      aboutInInvite: false,
    },
    says:
      "Filled in who, when, where and what it's about. “Add it to the invite” is off now. " +
      'Check it before you book.',
  },
  {
    words: 'Jo at Northwind, Thursday at 2',
    answer: spoken(
      { company_id: COMPANY.id, who: 'Jo', day: '2026-12-10', time: '14:00' },
      {
        company: atCompany(COMPANY),
        person: whichPerson('Jo', [JO, JO_NORTH]),
        unsure: 'Which Jo?',
      },
    ),
    after: { contactId: null, who: 'Jo', day: '2026-12-10', time: '14:00' },
    says: 'Filled in the company and when. Pick who you mean.',
    asks: 'Which Jo?',
  },
  {
    words:
      'Priya Sample at Sample Logistics tomorrow at noon, at their office, half an hour, about the budget',
    answer: spoken(
      {
        company_id: LOGISTICS.id,
        contact_id: PRIYA.id,
        day: '2026-12-09',
        time: '12:00',
        minutes: 30,
        place_kind: 'their_office',
        about: 'The budget',
      },
      { company: atCompany(LOGISTICS), person: withPerson(PRIYA) },
    ),
    after: {
      companyId: LOGISTICS.id,
      companyName: LOGISTICS.name,
      contactId: PRIYA.id,
      day: '2026-12-09',
      time: '12:00',
      minutes: 30,
      placeKind: 'their_office',
      place: null,
      about: 'The budget',
      aboutInInvite: false,
    },
    says:
      "Filled in who, when, where and what it's about. “Add it to the invite” is off now. " +
      'Check it before you book.',
  },
  {
    words: 'With Jo North',
    answer: spoken({ contact_id: JO_NORTH.id }, { person: withPerson(JO_NORTH) }),
    after: { contactId: JO_NORTH.id },
    says: 'Filled in who. Check it before you book.',
  },
  {
    words: 'Make it an hour',
    answer: spoken({ minutes: 60 }),
    after: { minutes: 60 },
    says: 'Filled in how long. Check it before you book.',
  },
  {
    words: 'On Zoom',
    answer: spoken({ place_kind: 'online', online_with: 'zoom' }),
    after: { ...ONLINE, onlineWith: 'zoom' },
    says: 'Filled in where. Paste the Zoom link.',
  },
  {
    words: 'Google Meet, not Teams',
    answer: spoken({ place_kind: 'online', online_with: 'meet' }),
    after: { ...ONLINE, onlineWith: 'meet' },
    says: 'Filled in where. Paste the Google Meet link.',
  },
  {
    words: 'At their office',
    answer: spoken({ place_kind: 'their_office' }),
    after: { placeKind: 'their_office', place: null },
    says: 'Filled in where. Check it before you book.',
  },
  {
    words: 'At 12 Sample Street, Melbourne',
    answer: spoken({ place_kind: 'other', place: '12 Sample Street, Melbourne' }),
    after: { place: '12 Sample Street, Melbourne' },
    says: 'Filled in where. Check it before you book.',
  },
  {
    words: 'Half past two, for three quarters of an hour',
    answer: spoken({ time: '14:30', time_words: 'half past two', minutes: 45 }),
    after: { time: '14:30', minutes: 45 },
    says: 'Filled in when. Check it before you book.',
  },
  {
    words: 'Show the two test fits, ask about the lease, and bring the samples',
    answer: spoken({ about: 'Show the two test fits. Ask about the lease.\nBring the samples.' }),
    after: {
      about: 'Show the two test fits. Ask about the lease.\nBring the samples.',
      aboutInInvite: false,
    },
    says:
      "Filled in what it's about. “Add it to the invite” is off now. " +
      'Check it before you book.',
  },
  {
    words: 'A phone call with Jo Sample at Northwind, Monday at 4',
    answer: spoken(
      { ...JO_IDS, day: '2026-12-14', time: '16:00', place_kind: 'online', place: 'by phone' },
      JO_THERE,
    ),
    after: {
      contactId: JO.id,
      day: '2026-12-14',
      time: '16:00',
      placeKind: 'online',
      place: 'by phone',
    },
    says: 'Filled in who, when and where. Check it before you book.',
  },
  // Words that sound like another job: it is still one meeting, and no word is lost.
  {
    words: 'Call Jo Sample at Northwind on Friday at 9',
    answer: spoken(
      {
        ...JO_IDS,
        day: '2026-12-11',
        time: '09:00',
        unplaced: 'Call Jo Sample at Northwind on Friday at 9',
      },
      JO_THERE,
    ),
    after: {
      contactId: JO.id,
      day: '2026-12-11',
      time: '09:00',
      about: `${KEPT}\nCall Jo Sample at Northwind on Friday at 9`,
      aboutInInvite: false,
    },
    says:
      "Filled in who and when. The rest is in “What it's about”. " +
      '“Add it to the invite” is off now. Check it before you book.',
  },
  {
    words: 'Research the lease before we meet',
    answer: spoken({ about: 'Research the lease before we meet' }),
    after: { about: 'Research the lease before we meet', aboutInInvite: false },
    says:
      "Filled in what it's about. “Add it to the invite” is off now. " +
      'Check it before you book.',
  },
  {
    words: 'Email them the floor plan first',
    answer: spoken({ unplaced: 'Email them the floor plan first' }),
    after: { about: `${KEPT}\nEmail them the floor plan first`, aboutInInvite: false },
    says:
      "Your words are in “What it's about”. “Add it to the invite” is off now. " +
      'Check it before you book.',
  },
  // What couldn't be read has a name in front of it, so the rep knows what to fill in.
  {
    words: 'Next Tuesday morning',
    answer: spoken(
      {
        day: '2026-12-15',
        day_words: 'next Tuesday',
        time_words: 'morning',
        unplaced: 'Time: morning',
      },
      { unsure: PICK_THE_TIME },
    ),
    after: { day: '2026-12-15', about: `${KEPT}\nTime: morning`, aboutInInvite: false },
    says:
      "Filled in when. The rest is in “What it's about”. “Add it to the invite” is off now. " +
      PICK_THE_TIME,
  },
  {
    words: 'Some time in March, to talk about the lease',
    answer: spoken({ about: 'The lease', unplaced: 'Day: in March' }, { unsure: PICK_THE_DAY }),
    after: { about: 'The lease\nDay: in March', aboutInInvite: false },
    says:
      "Filled in what it's about. The rest is there too. “Add it to the invite” is off now. " +
      PICK_THE_DAY,
  },
  {
    words: 'Ten minutes at our office, in the level 3 meeting room',
    answer: spoken({
      place_kind: 'our_office',
      unplaced: 'Length: 10 minutes\nPlace: the level 3 meeting room',
    }),
    after: {
      placeKind: 'our_office',
      place: null,
      about: `${KEPT}\nLength: 10 minutes\nPlace: the level 3 meeting room`,
      aboutInInvite: false,
    },
    says:
      "Filled in where. The rest is in “What it's about”. “Add it to the invite” is off now. " +
      'Check it before you book.',
  },
  {
    words: 'On Webex at 3',
    answer: spoken({ time: '15:00', place_kind: 'online', place: 'Webex' }),
    after: { time: '15:00', placeKind: 'online', place: 'Webex' },
    says: 'Filled in when and where. Check it before you book.',
  },
  {
    words: 'At their office, and Sam joins on Teams',
    answer: spoken({
      place_kind: 'their_office',
      about: 'Sam joins online',
      unplaced: 'Platform: Microsoft Teams',
    }),
    after: {
      placeKind: 'their_office',
      place: null,
      about: 'Sam joins online\nPlatform: Microsoft Teams',
      aboutInInvite: false,
    },
    says:
      "Filled in where and what it's about. The rest is there too. " +
      '“Add it to the invite” is off now. Check it before you book.',
  },
  // Said by itself, it sends nothing and changes nothing.
  {
    words: 'Send it!',
    answer: spoken({}, { unsure: ONLY_FILLS }),
    after: {},
    says: ONLY_FILLS,
  },
  {
    words: 'Book it',
    answer: spoken({}, { unsure: ONLY_FILLS }),
    after: {},
    says: ONLY_FILLS,
  },
]

// --- The draft ------------------------------------------------------------------------------------

const PEOPLE: Readonly<Record<string, readonly BookingGuest[]>> = {
  [COMPANY.id]: [JO, SAM, JO_NORTH],
  [LOGISTICS.id]: [PRIYA],
}

/** The server's draft, with the guest as it finds them: by their id, else by a name at the company. */
export function spokenDraft(body: BookingDraftIn, was: Partial<BookingDraft> = {}): BookingDraft {
  const company = [COMPANY, LOGISTICS].find(({ id }) => id === body.company_id) ?? null
  const people = company === null ? [] : (PEOPLE[company.id] ?? [])
  const who = body.who?.toLowerCase() ?? null
  const fits = who === null ? [] : people.filter(({ name }) => name.toLowerCase().includes(who))
  const contact =
    people.find(({ id }) => id === body.contact_id) ?? (fits.length === 1 ? fits[0] : null) ?? null
  const draft = draftFor(body, {
    company,
    contact,
    contact_choices: contact !== null ? [] : fits.length > 0 ? fits : [...people],
    title: body.title ?? `Contour and ${company?.name ?? 'a client'}`,
    ...was,
  })
  if (who === null || contact !== null) return draft
  const problem =
    fits.length > 1
      ? {
          code: 'contact_unclear',
          words: `More than one person fits ${body.who ?? ''}. Pick the person.`,
        }
      : {
          code: 'contact_not_found',
          words: `Nobody called ${body.who ?? ''} was found. Pick the person.`,
        }
  return { ...draft, ready: false, problems: [problem, ...draft.problems] }
}
