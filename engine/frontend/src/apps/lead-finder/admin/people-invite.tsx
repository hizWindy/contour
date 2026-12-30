/**
 * Invites on the People tab (PLAN-V37 Part 1, choices 1, 4, 6 and 8). An invite is the usual way
 * in: the new person gets an email with a link, and sets their own password on the Welcome page.
 *
 * - **Add person's two ways:** "Send an invite" (picked to start) and "Set a password now" (the
 *   way of 7 Dec, kept: a typed or made password, Show password and Copy sign-in details).
 * - **A non-Contour address** gets a warning under the email box, not a block: a typo there would
 *   send a sign-in link to a stranger. The result names the address the invite went to.
 * - **The result:** "Invite sent to …", or why the email didn't go, with "Copy invite link". A
 *   failed email never stops the account: the link is there to copy and send by hand.
 * - **A row** says where the invite stands ("Invited 9 Dec · hasn't joined yet") until the person
 *   sets their password, with "Copy invite link" and "Send again". Anyone else who can sign in
 *   gets "Send an invite", even once they have joined, as often as needed (14 Dec 2026, Al-khair's
 *   ask): their link sets a new password, and a sign-in with their own password stops it. Since
 *   20 Dec 2026 the two buttons are icons among the row's quick actions (`people-tools.tsx`).
 *
 * The link is a key to the account, so it is asked for on a click (`GET /people/{id}/invite`, each
 * look is logged) and never kept in the page's saved answers.
 */
import { Check, Copy, MailWarning, Send } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { isApiProblem } from '@/api/client'
import { useInviteLink, useSendInvite, type InviteSent, type Person } from '@/api/hooks'
import { useIsDemo } from '@/api/hooks/demo'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { firstName } from '@/shell/home-words'
import {
  COPY_FAILED,
  COPY_INVITE_LINK,
  LINK_COPIED,
  isDemoAddress,
  OUTSIDE_NOTE,
  OUTSIDE_WARNING,
  SEND_AGAIN,
  SEND_AN_INVITE,
  canInvite,
  copiedWords,
  emailDidntGo,
  invitedTo,
  inviteStatus,
  sentWords,
} from './people-invite-words'
import { RowTip, TOOL_SIZE } from './people-tools'

// --- The warning under the email box --------------------------------------------------------------

/** Under Add person's email box, while it holds a non-Contour address (choice 4). */
export function OutsideWarning({ id }: { id: string }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-caption text-review-ink">
      <MailWarning aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      {OUTSIDE_WARNING}
    </p>
  )
}

// --- Copying the link -----------------------------------------------------------------------------

/** The link, ready to select, for when copying didn't work. */
function LinkToSelect({ link }: { link: string }) {
  return (
    <code className="block rounded-md border bg-muted/40 px-3 py-2 font-mono text-caption break-all text-foreground select-all">
      {link}
    </code>
  )
}

/**
 * A button that copies a link it has: "Copied" for 2 seconds, or the link to select (unless it is
 * on screen already: `shown`).
 */
function CopyLink({ link, done, shown }: { link: string; done: string; shown: boolean }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const timer = useRef<number | null>(null)
  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      setFailed(true)
      return
    }
    setFailed(false)
    setCopied(true)
    toast(done)
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      setCopied(false)
      timer.current = null
    }, 2000)
  }
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : COPY_INVITE_LINK}
        </Button>
      </div>
      {failed ? (
        <>
          <p role="alert" className="text-caption text-foreground">
            {COPY_FAILED}
          </p>
          {shown ? null : <LinkToSelect link={link} />}
        </>
      ) : null}
    </div>
  )
}

// --- Add person's result --------------------------------------------------------------------------

/** "Invite sent to …" (or why the email didn't go), "Copy invite link" and Done. */
export function InviteSentBox({ sent, onDone }: { sent: InviteSent; onDone?: () => void }) {
  // On the demo site the samples' own domain is no outside address (PLAN-V39 T4-3), as under the
  // email box. On live the server's word stands alone.
  const demo = useIsDemo()
  const outside = sent.outside && !(demo && isDemoAddress(sent.to))
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <p role="status" className="text-ui text-foreground">
        {sentWords(sent)}
      </p>
      {outside ? (
        <p className="flex items-start gap-1.5 text-caption text-review-ink">
          <MailWarning aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {OUTSIDE_NOTE}
        </p>
      ) : null}
      {sent.emailed ? null : <LinkToSelect link={sent.link} />}
      <CopyLink link={sent.link} done={LINK_COPIED} shown={!sent.emailed} />
      {onDone ? (
        <div>
          <Button type="button" onClick={onDone}>
            Done
          </Button>
        </div>
      ) : null}
    </div>
  )
}

// --- A row's invite -------------------------------------------------------------------------------

/**
 * "Copy invite link" in a row: it asks for the link (logged), then copies it. One of the row's
 * quick actions since 20 Dec 2026: an icon, with its name in a tooltip.
 */
export function CopyRowLink({ person }: { person: Person }) {
  const ask = useInviteLink()
  const [shown, setShown] = useState<string | null>(null)
  return (
    <Popover
      open={shown !== null}
      onOpenChange={(open) => {
        if (!open) setShown(null)
      }}
    >
      <RowTip tip={COPY_INVITE_LINK}>
        <PopoverAnchor asChild>
          <Button
            type="button"
            variant="ghost"
            size={TOOL_SIZE}
            className="aria-disabled:opacity-50"
            aria-label={`Copy ${firstName(person.name)}'s invite link`}
            // Not `disabled`: a disabled button drops the keyboard's focus to the page (the review
            // of T1-4). It says it is busy, and a press while busy does nothing.
            aria-disabled={ask.isPending || undefined}
            onClick={() => {
              if (ask.isPending) return
              ask.mutate(person.id, {
                onSuccess: ({ link, ends_at }) => {
                  navigator.clipboard.writeText(link).then(
                    () => {
                      toast(copiedWords(ends_at))
                    },
                    () => {
                      setShown(link) // copying didn't work: the link is shown to select
                    },
                  )
                },
                onError: toastProblem,
              })
            }}
          >
            <Copy aria-hidden="true" />
          </Button>
        </PopoverAnchor>
      </RowTip>
      <PopoverContent align="end" className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
        <p className="text-ui text-foreground">{COPY_FAILED}</p>
        {shown ? <LinkToSelect link={shown} /> : null}
      </PopoverContent>
    </Popover>
  )
}

/**
 * "Send again", or "Send an invite" for a person who never had one. One of the row's quick
 * actions since 20 Dec 2026: an icon, with its name in a tooltip ("Sending." while it goes).
 */
export function SendRowInvite({ person }: { person: Person }) {
  const send = useSendInvite()
  const again = Boolean(person.invite)
  const label = again ? SEND_AGAIN : SEND_AN_INVITE
  return (
    <RowTip tip={send.isPending ? 'Sending.' : label}>
      <Button
        type="button"
        variant="ghost"
        size={TOOL_SIZE}
        className="aria-disabled:opacity-50"
        aria-label={`${label} to ${firstName(person.name)}`}
        aria-disabled={send.isPending || undefined}
        onClick={() => {
          if (send.isPending) return // busy: the focus stays on the button (the review of T1-4)
          send.mutate(person.id, {
            onSuccess: (sent) => {
              if (sent.emailed) {
                toast(invitedTo(sent.to))
                return
              }
              toast(emailDidntGo(sent.email_error), {
                action: {
                  label: COPY_INVITE_LINK,
                  onClick: () => {
                    void navigator.clipboard.writeText(sent.link).then(
                      () => toast(LINK_COPIED),
                      () => toast(COPY_FAILED),
                    )
                  },
                },
              })
            },
            onError: (problem) => {
              if (isApiProblem(problem) && problem.status === 409) {
                toast(problem.detail ?? problem.title)
                return
              }
              toastProblem(problem)
            },
          })
        }}
      >
        <Send aria-hidden="true" />
      </Button>
    </RowTip>
  )
}

/**
 * Under a person's email: where their invite stands, while the table is too narrow for its "Last
 * signed in" column (`INVITE_NOTE_HIDES`). "Copy invite link" and "Send again" or "Send an
 * invite" are in the row's quick actions since 20 Dec 2026 (`CopyRowLink`, `SendRowInvite`).
 */
export function InviteNote({ person }: { person: Person }) {
  if (!canInvite(person)) return null
  const status = inviteStatus(person)
  if (!status) return null
  return (
    <span
      data-slot="invite-note"
      className={cn('text-caption whitespace-normal text-muted-foreground', INVITE_NOTE_HIDES)}
    >
      {status}
    </span>
  )
}

/**
 * The table width from which the People table has room for its "Last signed in" column, and the
 * note under the email hides (`people.tsx`'s `@container/people`).
 */
export const INVITE_NOTE_HIDES = 'people-seen:hidden'
