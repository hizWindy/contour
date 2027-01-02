/**
 * The parts of Who on the booking card: one person's lines, the list to pick one from, and the
 * question when "Speak it" isn't sure who was meant (PLAN-V41 T2-9, "Which Jo?").
 *
 * The question has the server's own words. Under it is who it may be, one press each. When the mic
 * found nobody by that name, the company's people are there instead.
 */
import { TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { BookingGuest } from '@/api/hooks/bookings'
import type { Option, Question } from './speak'
import type { BookingFields } from './start'
import { NO_EMAIL, NO_TITLE_ON_RECORD, PICK_PERSON } from './words'

function Lines({ name, detail }: { name: string; detail: string | null }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="font-semibold break-words text-foreground">{name}</span>
      {detail === null ? null : (
        <span className="text-caption break-words text-muted-foreground">{detail}</span>
      )}
    </span>
  )
}

/** One person the invite can go to: a name, a job title and their email, or that none is known. */
export function GuestLines({ guest }: { guest: BookingGuest }) {
  const title = guest.job_title?.trim() || NO_TITLE_ON_RECORD
  const email = guest.has_email && guest.email ? guest.email : NO_EMAIL
  return <Lines name={guest.name} detail={`${title} · ${email}`} />
}

type OnPick = (changes: Partial<BookingFields>) => void

/** People, or companies, to pick one from. */
function ToPick({
  label,
  rows,
  onPick,
}: {
  label: string
  rows: readonly { id: string; words: ReactNode; changes: Partial<BookingFields> }[]
  onPick: OnPick
}) {
  return (
    <ul aria-label={label} className="flex flex-col rounded-lg border bg-card">
      {rows.map((row) => (
        <li key={row.id} className="border-b last:border-b-0">
          <button
            type="button"
            className="flex w-full items-center px-3 py-2 text-left transition-colors hover:bg-muted touch:min-h-11"
            onClick={() => {
              onPick(row.changes)
            }}
          >
            {row.words}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The company's people, to pick who the invite goes to. */
export function PeopleToPick({
  people,
  onPick,
}: {
  people: readonly BookingGuest[]
  onPick: OnPick
}) {
  return (
    <ToPick
      label={PICK_PERSON}
      rows={people.map((guest) => ({
        id: guest.id,
        words: <GuestLines guest={guest} />,
        changes: { contactId: guest.id, who: null },
      }))}
      onPick={onPick}
    />
  )
}

const optionRow = ({ id, name, detail, changes }: Option) => ({
  id,
  words: <Lines name={name} detail={detail} />,
  changes,
})

/**
 * The mic's question: a press answers it, and nothing books before that. `people`: who the server's
 * check of the card has by that name, or at that company, for a question with nobody under it.
 */
export function Asks({
  question,
  people,
  onPick,
}: {
  question: Question
  people: readonly BookingGuest[]
  onPick: OnPick
}) {
  const { words, options } = question
  return (
    <div data-slot="booking-asks" className="flex flex-col gap-1.5">
      <p className="flex items-start gap-2 text-review-ink">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0 break-words">{words}</span>
      </p>
      {options.length > 0 ? (
        <ToPick label={words} rows={options.map(optionRow)} onPick={onPick} />
      ) : people.length > 0 ? (
        <PeopleToPick people={people} onPick={onPick} />
      ) : null}
    </div>
  )
}
