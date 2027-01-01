/**
 * What a line of the sign-in log says on the Activity page (PLAN-V26 T3-3), in plain words. The
 * log keeps facts in `details`; only the ones named here are shown.
 *
 * Connecting or disconnecting an Outlook calendar (PLAN-V35 T6-2) is logged as a changed account
 * whose field is `outlook_calendar`, with which of the two it was. It reads "Outlook calendar
 * connected" or "Outlook calendar disconnected", and "By Pat Sample" under it when an admin did
 * it. The log holds no token and no Microsoft address, so neither can show.
 *
 * PLAN-V37 Part 1: "Invite sent" (or "Invite made, the email didn't go"), "Invite link copied" and
 * "Joined with the invite link". The log holds no link and no address. Part 2: "Deleted" and
 * "Restored", with who did it under each.
 */
import type { SignInItem } from '@/api/hooks/activity'

const EVENTS: Record<string, string> = {
  sign_in: 'Signed in',
  sign_in_failed: 'Wrong password',
  account_locked: 'Locked after too many wrong tries',
  sign_out: 'Signed out',
  sign_out_everywhere: 'Signed out everywhere',
  password_changed: 'Password changed',
  account_created: 'Account made',
  account_changed: 'Account changed',
  invite_sent: 'Invite sent', // PLAN-V37 T1-2
  invite_used: 'Joined with the invite link', // PLAN-V37 T1-1
  account_deleted: 'Deleted', // PLAN-V37 T2-1
  account_restored: 'Restored', // PLAN-V37 T2-1
}

const FIELDS: Record<string, string> = {
  username: 'username',
  position: 'position',
  department: 'department',
  role: 'role',
  features: 'access',
  active: 'can sign in',
  hubspot_owner: 'HubSpot user',
  name: 'name',
  live_voice: 'live voice', // PLAN-V28 T1-1: a paid service, so its switch is named
  outlook_calendar: 'Outlook calendar', // PLAN-V35 T6-2: for a line that doesn't say which way
}

/** PLAN-V35 T6-2: what happened to the person's Outlook calendar, as the log names it. */
const OUTLOOK: Record<string, string> = {
  connected: 'Outlook calendar connected',
  disconnected: 'Outlook calendar disconnected',
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

/** "Password changed", "Unlocked", "Changed: username, position", "Outlook calendar connected". */
export function eventWords({ event, details }: SignInItem): string {
  // PLAN-V37: an invite whose email didn't go, a look at the link, and a link that matched no one.
  if (event === 'invite_sent' && details.emailed === false)
    return "Invite made, the email didn't go"
  if (event === 'sign_in_failed' && details.reason === 'unknown_invite') {
    return 'An invite link that matches no one'
  }
  if (event === 'account_changed') {
    if (details.unlocked === true) return 'Unlocked'
    if (details.looked_at === 'invite_link') return 'Invite link copied'
    const fields: unknown[] = Array.isArray(details.fields) ? details.fields : []
    // A connect or a disconnect is a line of its own: the calendar is its only field.
    const outlook =
      typeof details.outlook === 'string' && Object.hasOwn(OUTLOOK, details.outlook)
        ? OUTLOOK[details.outlook]
        : undefined
    if (outlook && fields.length === 1 && fields[0] === 'outlook_calendar') return outlook
    const named = fields.flatMap((field) => {
      const word = typeof field === 'string' ? FIELDS[field] : undefined
      return word ? [word] : []
    })
    if (named.length > 0) return `Changed: ${named.join(', ')}`
  }
  return EVENTS[event] ?? event
}

/** The facts under it: the username's change, who did it, and from where. */
export function eventFacts({ ip, device, details }: SignInItem): string[] {
  const facts: string[] = []
  if ('username_to' in details) {
    const from = text(details.username_from) ?? 'none'
    const to = text(details.username_to) ?? 'none'
    facts.push(`Username ${from} to ${to}`)
  }
  if (details.signed_out === false) facts.push('Open browsers stayed signed in')
  const signedOut = text(details.signed_out_device)
  if (signedOut) facts.push(signedOut)

  const admin = text(details.admin_name)
  if (admin) {
    facts.push(`By ${admin}`)
    const from = [text(details.admin_device), text(details.admin_ip)].filter(Boolean).join(', ')
    if (from) facts.push(from)
  } else if (details.by === 'command') {
    facts.push('By a server command')
  }
  const own = [device, ip].filter(Boolean).join(', ')
  if (own) facts.push(own)
  return facts
}
