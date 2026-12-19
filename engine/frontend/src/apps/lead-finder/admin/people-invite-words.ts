/**
 * The words and rules with no screen of the People tab's invites (PLAN-V37 Part 1), for
 * `people-invite.tsx` and `people.tsx`. Every word is TBC at Al-khair's look (A4).
 */
import type { InviteSent, Person } from '@/api/hooks'
import type { OptionCard } from '@/components/motion/option-cards'
import { formatShortDate } from '@/lib/format'
import { hasEnded } from './people-rules'

// --- Words (PLAN-V37 "Words on screen") ---------------------------------------------------------

export const HOW_THEY_GET_IN = 'How they get in'
export const SEND_AN_INVITE = 'Send an invite'
export const SET_A_PASSWORD_NOW = 'Set a password now'
export const SEND_AGAIN = 'Send again'
export const COPY_INVITE_LINK = 'Copy invite link'
export const LINK_COPIED = 'Link copied. It works once, for 7 days.'
export const OUTSIDE_WARNING = "This isn't a Contour address. Check it before the invite goes."
export const OUTSIDE_NOTE = "This isn't a Contour address. Check it's the right one."
export const COPY_FAILED = "Copying didn't work. Select the link and copy it."

// --- Add person's two ways (choice 1) ------------------------------------------------------------

export type AddWay = 'invite' | 'password'

export const ADD_WAYS: readonly OptionCard<AddWay>[] = [
  {
    value: 'invite',
    title: SEND_AN_INVITE,
    description: 'They get an email and set their own password.',
  },
  {
    value: 'password',
    title: SET_A_PASSWORD_NOW,
    description: 'Type one, or we make one. You send it to them.',
  },
]

export function invitedTo(address: string): string {
  return `Invite sent to ${address}.`
}

/** "The email didn't go: <the email's plain error>. Copy the link and send it yourself." */
export function emailDidntGo(error: string | null | undefined): string {
  const said = (error ?? 'the email service had a problem').replace(/\.$/, '')
  const reason = said.charAt(0).toLowerCase() + said.slice(1)
  return `The email didn't go: ${reason}. Copy the link and send it yourself.`
}

/** What the result and the toast say about an invite that went, or didn't. */
export function sentWords(sent: Pick<InviteSent, 'to' | 'emailed' | 'email_error'>): string {
  return sent.emailed ? invitedTo(sent.to) : emailDidntGo(sent.email_error)
}

/** "Link copied. It works once, until 16 Dec." for a link that has already been out a while. */
export function copiedWords(endsAt: string): string {
  return `Link copied. It works once, until ${formatShortDate(endsAt)}.`
}

/**
 * Where a person's invite stands, in their row (choice 6). Null: no invite waiting. A person who
 * has joined and got another invite (14 Dec 2026) has no "hasn't joined yet".
 */
export function inviteStatus(person: Pick<Person, 'invite' | 'last_signed_in_at'>): string | null {
  const { invite } = person
  if (!invite) return null
  const notJoined = person.last_signed_in_at ? '' : " · hasn't joined yet"
  if (invite.ended) return `Invite ended ${formatShortDate(invite.ends_at)}${notJoined}`
  if (invite.email_failed) return `Invited ${formatShortDate(invite.sent_at)} · the email didn't go`
  return `Invited ${formatShortDate(invite.sent_at)}${notJoined}`
}

/** The demo site's samples all have this domain (reserved for examples, so it reaches nobody). */
export const DEMO_DOMAIN = 'example.com'

/** An address at the samples' own domain: on the demo site it is no outside address. */
export function isDemoAddress(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${DEMO_DOMAIN}`)
}

/**
 * Not a Contour address (choice 4): its domain isn't one of Contour's. Nothing is said until the
 * address has a domain, or while the domains aren't known.
 */
export function isOutside(email: string, domains: readonly string[] | undefined): boolean {
  if (!domains || domains.length === 0) return false
  const at = email.trim().lastIndexOf('@')
  const domain =
    at < 0
      ? ''
      : email
          .trim()
          .slice(at + 1)
          .toLowerCase()
  if (!domain.includes('.')) return false
  return !domains.some((item) => item.toLowerCase() === domain)
}

/**
 * Whether a row offers an invite: anyone who can sign in (choice 6). Since 14 Dec 2026 that takes
 * in a person who has joined (Al-khair's ask), as often as needed: their link sets a new password.
 */
export function canInvite(person: Person, now: number = Date.now()): boolean {
  return person.active && !hasEnded(person, now) && !person.deleted_at
}
