/**
 * One person's buttons on Who to call (PLAN-V34 T5-5, choices 37 and 38): Get email and Get phone,
 * each with what a click costs, then Save to HubSpot once a click found something.
 *
 * - **Behind Levi's switch** (`CONTACTS_ON_CLICK_OK`): the tab shows these only while it is on, to
 *   someone who may click (never a Viewer). A button whose month's credits are used up, or whose
 *   service isn't connected, is off, and the list says why once. So is Get email for a company in
 *   HubSpot, or that may be, until Levi's OK (the offer's `held_back`, asked for this lead).
 * - **Get email** shows the email Core Signal found, and how sure it is. **Get phone** says
 *   "Looking up…" until Signal Hire's answer comes, through a tab change too. Each says it is
 *   shown until the page closes. When the answer comes and its button goes, the focus moves to
 *   the answer's line (back to the button, if it stays), so a keyboard or a screen reader keeps
 *   its place. Never when the person has moved the focus on.
 * - **Save to HubSpot:** one click, then 5 seconds with Undo (`lib/hold.ts`, DESIGN.md "Actions and
 *   forms"). Focus moves to Undo, and Undo, Esc or leaving the card sends nothing. Then the
 *   contact is made and linked to the company, or HubSpot's own contact with that email is
 *   linked ("Already in HubSpot"). Until the company is in HubSpot, the button says "Send the
 *   company first". Once saved, it is gone, so a person isn't saved twice.
 * - **Never kept:** the email and the phone stay in this page's memory (`useFoundContact`), and
 *   go to HubSpot only with a save.
 *
 * Every text came from a service, so all of it is plain text, and the link to HubSpot goes
 * through `SourceLink`.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  putSaved,
  useAskPhone,
  useFoundContact,
  useGetEmail,
  usePhoneLookup,
  useSaveToHubSpot,
  type FoundContact,
} from '@/api/hooks/lead-contacts'
import type { ContactsOffer } from '@/api/types'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { Countdown } from '@/components/countdown'
import { SourceLink } from '@/components/source-link'
import { Button } from '@/components/ui/button'
import { HOLD_MS, runHold, type HoldTimer } from '@/lib/hold'
import { toastProblem } from '@/lib/problems'
import {
  canAsk,
  type ContactKind,
  emailWords,
  getWords,
  holdWords,
  isSaved,
  LOOKING_UP,
  lookingUpWords,
  NO_EMAIL,
  NO_PHONE,
  OPEN_IN_HUBSPOT,
  PHONE_FAILED,
  PHONE_WORDS,
  SAVE,
  SAVE_AGAIN,
  savedWords,
  SAVING,
  SEND_COMPANY_FIRST,
  UNDO,
} from './contact-words'
import type { PersonToCall } from './words'

type Phone = NonNullable<FoundContact['phone']>

/** True when the focus went back to the page itself, as when the focused button went away. */
function focusLost(): boolean {
  const active = document.activeElement
  return active === null || active === document.body
}

/** The words for a phone's lookup that ended, or none while it runs. */
function phoneWords(phone: Phone): string | null {
  if (phone.state === 'looking_up' || phone.value) return null
  if (phone.state === 'none') return NO_PHONE
  return phone.state === 'ended' && phone.words ? phone.words : PHONE_FAILED
}

export interface PersonContactsProps {
  leadId: string
  person: PersonToCall & { key: string }
  /** The offer, while the switch is on and this person may click. */
  offer: ContactsOffer
  /** The lead's company is in HubSpot (a possible match isn't): a person can be saved to it. */
  companyInHubSpot: boolean
  /** The person may send to HubSpot. */
  canSave: boolean
  /** The hold's length. Tests keep the 5 seconds. */
  holdMs?: number
}

export function PersonContacts({
  leadId,
  person,
  offer,
  companyInHubSpot,
  canSave,
  holdMs = HOLD_MS,
}: PersonContactsProps) {
  const found = useFoundContact(leadId, person.key)
  const getEmail = useGetEmail()
  const askPhone = useAskPhone()
  usePhoneLookup(leadId, person.key, found?.phone)
  const phone = found?.phone
  const emailBusy = getEmail.isPending
  const phoneBusy = askPhone.isPending || phone?.state === 'looking_up'
  // A lookup that ended without an answer may be asked again; an answer stays.
  const askEmail = person.emailLookup && (found?.email === undefined || emailBusy)
  const askPhoneAgain = phone?.state === 'failed' || phone?.state === 'ended'
  const askForPhone = person.phoneLookup && (phone === undefined || askPhoneAgain || phoneBusy)
  const email = found?.email?.value ?? null
  const phoneNumber = phone?.value ?? null
  const variables = { leadId, person: person.key }

  // The click this row waits on. Once it has its answer (or failed), the focus goes to the answer's
  // line, or back to the button if it stays, but only if it was lost with the button.
  const asked = useRef<ContactKind | null>(null)
  const emailButton = useRef<HTMLButtonElement>(null)
  const phoneButton = useRef<HTMLButtonElement>(null)
  const emailLine = useRef<HTMLParagraphElement>(null)
  const phoneLine = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const kind = asked.current
    if (kind === null || (kind === 'email' ? emailBusy : phoneBusy)) return
    asked.current = null
    if (!focusLost()) return
    const stays = kind === 'email' ? askEmail : askForPhone
    const button = kind === 'email' ? emailButton : phoneButton
    const line = kind === 'email' ? emailLine : phoneLine
    const target = stays ? button.current : line.current
    target?.focus()
  })

  return (
    <div className="flex flex-col gap-1.5" data-slot="person-contacts">
      {askEmail || askForPhone ? (
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label={`Contact details for ${person.name}`}
        >
          {askEmail ? (
            <Button
              ref={emailButton}
              type="button"
              variant="outline"
              size="sm"
              disabled={emailBusy || !canAsk(offer.email)}
              onClick={() => {
                asked.current = 'email'
                getEmail.mutate(variables, { onError: toastProblem })
              }}
            >
              {emailBusy ? LOOKING_UP : getWords('email', offer.email)}
            </Button>
          ) : null}
          {askForPhone ? (
            <Button
              ref={phoneButton}
              type="button"
              variant="outline"
              size="sm"
              disabled={phoneBusy || !canAsk(offer.phone)}
              onClick={() => {
                asked.current = 'phone'
                askPhone.mutate(variables, { onError: toastProblem })
              }}
            >
              {phoneBusy ? LOOKING_UP : getWords('phone', offer.phone)}
            </Button>
          ) : null}
        </div>
      ) : null}
      {/* What a click found, said when it comes. */}
      <div aria-live="polite" className="flex flex-col gap-1.5">
        <span className="sr-only">
          {emailBusy ? lookingUpWords('email', person.name) : ''}
          {phoneBusy ? lookingUpWords('phone', person.name) : ''}
        </span>
        {found?.email ? (
          <p
            ref={emailLine}
            tabIndex={-1}
            className="flex flex-wrap items-baseline gap-x-2 outline-none"
          >
            {email ? (
              <>
                <span className="break-all select-all">{email}</span>
                <span className="text-caption text-muted-foreground">
                  {emailWords(found.email.confidence)}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">{NO_EMAIL}</span>
            )}
          </p>
        ) : null}
        {phone && phoneNumber ? (
          <p
            ref={phoneLine}
            tabIndex={-1}
            className="flex flex-wrap items-baseline gap-x-2 outline-none"
          >
            <span className="select-all">{phoneNumber}</span>
            <span className="text-caption text-muted-foreground">{PHONE_WORDS}</span>
          </p>
        ) : null}
        {phone && phoneWords(phone) ? (
          <p ref={phoneLine} tabIndex={-1} className="text-muted-foreground outline-none">
            {phoneWords(phone)}
          </p>
        ) : null}
      </div>
      {canSave && (email || phoneNumber) ? (
        <SaveToHubSpot
          leadId={leadId}
          person={person}
          email={email}
          phone={phoneNumber}
          offer={offer}
          companyInHubSpot={companyInHubSpot}
          holdMs={holdMs}
        />
      ) : null}
    </div>
  )
}

type Phase = 'idle' | 'hold' | 'sending'

function SaveToHubSpot({
  leadId,
  person,
  email,
  phone,
  offer,
  companyInHubSpot,
  holdMs,
}: {
  leadId: string
  person: PersonToCall & { key: string }
  email: string | null
  phone: string | null
  offer: ContactsOffer
  companyInHubSpot: boolean
  holdMs: number
}) {
  const client = useQueryClient()
  const save = useSaveToHubSpot()
  const opens = useOpensHubSpot()
  const saved = useFoundContact(leadId, person.key)?.saved
  const [phase, setPhase] = useState<Phase>('idle')
  const timer = useRef<HoldTimer | null>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)
  const lastPhase = useRef<Phase>(phase)

  // Leaving the card, or the page, in the 5 seconds sends nothing.
  useEffect(
    () => () => {
      timer.current?.stop()
    },
    [],
  )
  // The focus follows the step: Undo while the hold runs, the button again after Undo, and the
  // line that says what happened once it goes.
  useEffect(() => {
    const before = lastPhase.current
    lastPhase.current = phase
    if (phase === before) return
    if (phase === 'hold') undoRef.current?.focus()
    else if (phase === 'sending') statusRef.current?.focus()
    else if (before === 'hold') saveRef.current?.focus()
  }, [phase])

  if (!companyInHubSpot) {
    return (
      <Button type="button" variant="outline" size="sm" className="w-fit" disabled>
        {SEND_COMPANY_FIRST}
      </Button>
    )
  }

  const start = (): void => {
    setPhase('hold')
    timer.current = runHold({
      ms: holdMs,
      send: () => {
        timer.current = null
        setPhase('sending')
        save.mutate(
          { leadId, person: person.key, email, phone },
          {
            onSuccess: (out) => {
              putSaved(client, leadId, person.key, out)
            },
            onError: toastProblem,
            onSettled: () => {
              setPhase('idle')
            },
          },
        )
      },
      onUndo: () => {
        timer.current = null
        setPhase('idle')
      },
    })
  }

  // Esc in the hold is Undo.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape' || phase !== 'hold') return
    event.preventDefault()
    event.stopPropagation()
    timer.current?.undo()
  }

  const done = isSaved(saved)
  return (
    <div className="flex flex-col gap-1.5" data-slot="save-to-hubspot" onKeyDown={onKeyDown}>
      {phase === 'hold' ? (
        <div className="flex flex-wrap items-center gap-3">
          <Countdown ms={holdMs} words={holdWords} />
          <Button
            ref={undoRef}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              timer.current?.undo()
            }}
          >
            {UNDO}
          </Button>
        </div>
      ) : null}
      {phase === 'idle' && !done ? (
        <Button
          ref={saveRef}
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={!offer.save.can_save}
          onClick={start}
        >
          {saved ? SAVE_AGAIN : SAVE}
        </Button>
      ) : null}
      <div
        ref={statusRef}
        tabIndex={-1}
        role="status"
        className="flex flex-wrap items-baseline gap-x-2 outline-none"
      >
        {phase === 'sending' ? <span>{SAVING}</span> : null}
        {phase === 'idle' && saved ? (
          <>
            <span className={done ? undefined : 'text-muted-foreground'}>{savedWords(saved)}</span>
            {done && opens && saved.contact_url ? (
              <SourceLink href={saved.contact_url} label={OPEN_IN_HUBSPOT} />
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  )
}
