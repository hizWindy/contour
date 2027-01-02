/**
 * The review's suggested email (PLAN-V29 choice 35): a subject and 3 to 5 lines. It shows as text
 * with Copy, in the page's bottom part "Suggested email" (PLAN-V32 choice 16), which names it and
 * which "Draft the email" opens (choice 18). Contour sends no email itself. Each of its lines
 * cites its facts, and one plain source line under the whole email says where it came from
 * (PLAN-V32 T1-2, TBC at the look): a line under each sentence would break the email up.
 *
 * How it looks is the shared email part (`components/email-draft`, PLAN-V41 T3-4). A deal's own are
 * here: its sources, its line, and its task.
 *
 * "Make it a task" adds it as one HubSpot email task, due today, on the deal's company and linked
 * to the deal (`task-dialog.tsx`: its preview, the 5-second hold with Undo, then the send, under
 * one Idempotency-Key). A Viewer sees the email, and no button. Someone with no HubSpot user can't
 * have a task of their own in HubSpot (the server refuses it, PLAN-V23 T3-2), and this page can't
 * give it to a teammate: they get Copy only, and the line says why.
 */
import { useRef, useState } from 'react'
import type { AssistantTaskIn, DealRow, ReviewEmail } from '@/api/types'
import { useNoHubSpotUser } from '@/auth/hubspot-user'
import { EmailDraft, EmailWords } from '@/components/email-draft'
import { SourceLine } from '@/components/sources'
import { focusIfThere } from '@/lib/focus'
import { HOLD_MS } from '@/lib/hold'
import { emailText, plainSourcesOf, taskBodyOf, type SourceMap } from './review-data'
import TaskDialog from './task-dialog'

const SENDS_NO_EMAIL = 'Contour sends no email itself. Copy it, or make it a task in HubSpot.'
/** Why there is only Copy, for someone with no HubSpot user (the server's own first sentence). */
const NO_USER_LINE =
  "Contour sends no email itself. You don't have a HubSpot user, so this can't go to HubSpot as a task. Copy it instead."

/** Every fact the email cites, its subject's and each line's: the source line names each once. */
function emailIds(email: ReviewEmail): string[] {
  return [...email.subject_sources, ...email.lines.flatMap((line) => line.sources)]
}

export function EmailPart({
  deal,
  email,
  sources,
  canTask,
  holdMs = HOLD_MS,
}: {
  deal: DealRow
  email: ReviewEmail
  sources: SourceMap
  /** Not a Viewer: Make it a task shows. */
  canTask: boolean
  holdMs?: number
}) {
  const [open, setOpen] = useState(false)
  const [run, setRun] = useState(0)
  const [body, setBody] = useState<AssistantTaskIn | null>(null)
  // Make it a task: the focus comes back to it as the dialog closes (WCAG 2.4.3).
  const opener = useRef<HTMLButtonElement>(null)
  const noUser = useNoHubSpotUser()
  const makeTask = (): void => {
    setBody(taskBodyOf(deal, email))
    setRun((now) => now + 1)
    setOpen(true)
  }
  return (
    <>
      <EmailDraft
        under={<SourceLine sources={plainSourcesOf(emailIds(email), sources)} />}
        note={noUser ? NO_USER_LINE : SENDS_NO_EMAIL}
        copies={emailText(email)}
        onTask={canTask && !noUser ? makeTask : undefined}
        taskRef={opener}
      >
        <EmailWords subject={email.subject} lines={email.lines.map((line) => line.text)} />
      </EmailDraft>
      {body ? (
        <TaskDialog
          key={run}
          open={open}
          onOpenChange={setOpen}
          body={body}
          holdMs={holdMs}
          focusBack={() => focusIfThere(opener.current)}
        />
      ) : null}
    </>
  )
}
