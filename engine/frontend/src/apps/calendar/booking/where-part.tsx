/**
 * Where, on the booking card (PLAN-V35 T6-4; PLAN-V41 T2-8, choices 21 to 24): their office (the
 * company's address, which can be changed), our office, online, or "Other", which takes any place
 * and the link of any other video call.
 *
 * - **Online shows the three platforms at once** (`platforms.tsx`). Microsoft Teams is picked first
 *   and makes its own link. Zoom and Google Meet show one box for theirs. A meeting that was said
 *   to be on something else ("Webex") shows those words in a box, with none of the three picked.
 * - **What is known is said before it matters:** an account that can't make Teams meetings says so
 *   on its card at once, and a meeting that leaves its platform says what happens to its link. They
 *   are quiet lines, and none of them stops the booking.
 * - **Nothing moves when the server's answer arrives:** its line has room from the start.
 * - **What a pick shows comes into view:** on a phone the three platforms and a link's box are under
 *   the fold, and "Book it" is off until the link is there.
 */
import { useEffect, useId, useRef } from 'react'
import type { BookingDraft, BookingDraftProblem, PlaceKind } from '@/api/hooks/bookings'
import { useOutlookConnection } from '@/api/hooks/calendar'
import { Segmented } from '@/components/motion/segmented'
import { useStill } from '@/components/motion/use-still'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Note, Problems, TOUCH_TEXT } from './card-parts'
import { PlatformCards } from './platforms'
import type { BookingFields, PastedPlatform } from './start'
import { keepsRoom, keptLink, linkIn, platformLine, whereNotes, whereShown } from './where'
import {
  ADDRESS,
  ADDRESS_HELP,
  LINK_KEPT_HELP,
  linkLabel,
  OTHER_PLACE,
  PLACE_BUTTONS,
  WHERE,
} from './words'

const PLACES: readonly PlaceKind[] = ['their_office', 'our_office', 'online', 'other']
/** As long a link as the server reads. */
const LINK_MAX = 2000

export interface WherePartProps {
  fields: BookingFields
  onChange: (changes: Partial<BookingFields>) => void
  draft: BookingDraft | undefined
  /** A move: the meeting as it is now. Null: a new meeting, or not here yet. */
  was: BookingDraft | null
  moving: boolean
  /** What is wrong with the link, while the last answer is about this one. */
  problems: readonly BookingDraftProblem[]
  /** The last answer is about this place. */
  holds: boolean
  /** No platforms to pick from: an online meeting gets Microsoft Teams by itself. */
  plain?: boolean
}

export function WherePart({
  fields,
  onChange,
  draft,
  was,
  moving,
  problems,
  holds,
  plain = false,
}: WherePartProps) {
  const whereId = useId()
  const placeId = useId()
  const helpId = useId()
  const linkId = useId()
  const notesId = useId()
  const connection = useOutlookConnection(false).data
  const teamsOk = draft?.teams_ok ?? connection?.teams_ok ?? null
  const known = { draft, was, moving }
  const shown = whereShown(fields, known)
  const { kind, words } = shown
  const pasted = plain ? null : shown.pasted
  // The address, the place, or what an online meeting is on when it is none of the three.
  const place =
    kind === 'online' ? words : kind === 'our_office' ? null : (fields.place ?? draft?.place ?? '')
  const notes = whereNotes(shown, known, { holds, teamsOk })

  const section = useRef<HTMLElement>(null)
  const justPicked = useRef(false)
  const still = useStill()
  useEffect(() => {
    if (!justPicked.current) return
    justPicked.current = false
    section.current?.lastElementChild?.scrollIntoView({
      block: 'nearest',
      behavior: still ? 'auto' : 'smooth',
    })
  }, [kind, shown.platform, still])

  const setLink = (platform: PastedPlatform, link: string): void => {
    onChange({
      placeKind: 'online',
      onlineWith: platform,
      links: { ...fields.links, [platform]: link },
    })
  }

  return (
    <section
      ref={section}
      aria-labelledby={whereId}
      // The margin is the card's own foot, which stays over what scrolls.
      className="flex flex-col gap-2 *:scroll-mb-24"
    >
      <h3 id={whereId} className="text-ui font-semibold text-foreground">
        {WHERE}
      </h3>
      <Segmented
        aria-labelledby={whereId}
        // Four places in a row are wider than a phone's card, and the last was off its edge.
        // Under 640px they sit two by two, each a full 44px, with nothing to swipe to.
        scroll={false}
        className="max-sm:grid max-sm:w-full max-sm:grid-cols-2"
        options={PLACES.map((place) => ({ value: place, label: PLACE_BUTTONS[place] }))}
        value={kind}
        onChange={(place) => {
          justPicked.current = true
          // Another kind of place starts from its own words: an office's address isn't a link.
          onChange({ placeKind: place, place: null })
        }}
      />
      {kind === 'online' && !plain ? (
        <PlatformCards
          value={shown.platform}
          lineOf={(platform) => platformLine(platform, known, teamsOk)}
          onChange={(platform) => {
            justPicked.current = true
            // It is on this one now, so the words for another one go.
            onChange({ placeKind: 'online', onlineWith: platform, place: null })
          }}
        />
      ) : null}
      {place !== null ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={placeId}>{kind === 'their_office' ? ADDRESS : OTHER_PLACE}</Label>
          <Input
            id={placeId}
            value={place}
            maxLength={500}
            autoComplete="off"
            aria-describedby={kind === 'their_office' ? helpId : undefined}
            className={TOUCH_TEXT}
            onChange={(event) => {
              const typed = { place: event.target.value }
              // Emptied, an online meeting is on Microsoft Teams again.
              onChange(kind === 'online' ? { ...typed, placeKind: kind } : typed)
            }}
          />
          {kind === 'their_office' ? (
            <p id={helpId} className="text-caption text-muted-foreground">
              {ADDRESS_HELP}
            </p>
          ) : null}
        </div>
      ) : null}
      {pasted !== null ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={linkId}>{linkLabel(pasted)}</Label>
          <Input
            id={linkId}
            type="url"
            inputMode="url"
            value={shown.link}
            maxLength={LINK_MAX}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={problems.some(({ code }) => code === 'link_unreadable') || undefined}
            aria-describedby={notesId}
            className={TOUCH_TEXT}
            onChange={(event) => {
              setLink(pasted, event.target.value)
            }}
            onPaste={(event) => {
              const link = linkIn(event.clipboardData.getData('text'))
              if (link === null) return
              event.preventDefault()
              setLink(pasted, link)
            }}
          />
        </div>
      ) : null}
      {notes.length > 0 || (!plain && keepsRoom(shown, known)) ? (
        <div
          id={notesId}
          role="status"
          aria-atomic="false"
          data-slot="booking-where-notes"
          className="flex min-h-5 flex-col gap-1 max-sm:min-h-10"
        >
          {pasted !== null && shown.link.trim() === '' && keptLink(pasted, known) !== null ? (
            <Note>{LINK_KEPT_HELP}</Note>
          ) : (
            <Problems problems={problems} />
          )}
          {notes.map((words) => (
            <Note key={words}>{words}</Note>
          ))}
        </div>
      ) : null}
    </section>
  )
}
