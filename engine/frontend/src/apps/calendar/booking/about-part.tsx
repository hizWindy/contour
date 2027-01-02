/**
 * "What it's about", on the booking card (PLAN-V41 T2-8, choice 20): a few words for the meeting,
 * up to 1,000 letters. It is optional.
 *
 * - **Only your team sees it,** until "Add it to the invite" is switched on. The switch is off each
 *   time a card opens, so a private note never reaches the client by accident. Who reads it is
 *   said under the box, and with the switch on, "The invite says" shows it as the client will.
 * - **An email address or a phone number in it is left out** by the server, and a quiet line says so.
 */
import { useId } from 'react'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Note, TOUCH_TEXT } from './card-parts'
import type { BookingFields } from './start'
import { ABOUT, ABOUT_MAX, ADD_TO_INVITE, GUEST_SEES_IT, ONLY_YOUR_TEAM, OPTIONAL } from './words'

export function AboutPart({
  fields,
  onChange,
  notes,
}: {
  fields: Pick<BookingFields, 'about' | 'aboutInInvite'>
  onChange: (changes: Partial<BookingFields>) => void
  /** What the server left out of it, in its own words. */
  notes: readonly string[]
}) {
  const aboutId = useId()
  const readersId = useId()
  const inviteId = useId()
  const shared = fields.aboutInInvite
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={aboutId} className="gap-1 text-ui font-semibold">
        {ABOUT} <span className="font-normal text-muted-foreground">{OPTIONAL}</span>
      </Label>
      <Textarea
        id={aboutId}
        rows={2}
        value={fields.about ?? ''}
        maxLength={ABOUT_MAX}
        aria-describedby={readersId}
        className={TOUCH_TEXT}
        onChange={(event) => {
          onChange({ about: event.target.value })
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p id={readersId} className="text-caption text-muted-foreground">
          {shared ? GUEST_SEES_IT : ONLY_YOUR_TEAM}
        </p>
        {/* The words are the switch's label, so a fingertip has all of it to land on. */}
        <label htmlFor={inviteId} className="flex items-center gap-3 touch:min-h-11">
          <span className="text-caption text-foreground">{ADD_TO_INVITE}</span>
          <Switch
            id={inviteId}
            checked={shared}
            aria-describedby={readersId}
            onCheckedChange={(checked) => {
              onChange({ aboutInInvite: checked })
            }}
          />
        </label>
      </div>
      {notes.map((words) => (
        <Note key={words}>{words}</Note>
      ))}
    </div>
  )
}
