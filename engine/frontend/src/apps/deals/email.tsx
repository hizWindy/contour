/**
 * The review's suggested email (PLAN-V29 choice 35): a subject and 3 to 5 lines. It shows as text
 * with Copy, in the page's bottom part "Suggested email" (PLAN-V32 choice 16), which names it and
 * which "Draft the email" opens (choice 18). Contour sends no email itself. Each of its lines
 * cites its facts, and one plain source line under the whole email says where it came from
 * (PLAN-V32 T1-2, TBC at the look): a line under each sentence would break the email up.
 *
 * "Make it a task" adds it as one HubSpot email task, due today, on the deal's company and linked
 * to the deal (`task-dialog.tsx`: its preview, the 5-second hold with Undo, then the send, under
 * one Idempotency-Key). A Viewer sees the email, and no button. Someone with no HubSpot user can't
 * have a task of their own in HubSpot (the server refuses it, PLAN-V23 T3-2), and this page can't
 * give it to a teammate: they get Copy only, and the line says why.
 */
import { ListTodo } from 'lucide-react'
import { useRef, useState } from 'react'
import type { AssistantTaskIn, DealRow, ReviewEmail } from '@/api/types'
import { useNoHubSpotUser } from '@/auth/hubspot-user'
import { CopyButton } from '@/components/copy-button'
import { SourceLine } from '@/components/sources'
import { Button } from '@/components/ui/button'
import { focusIfThere } from '@/lib/focus'
import { HOLD_MS } from '@/lib/hold'
import { emailText, plainSourcesOf, taskBodyOf, type SourceMap } from './review-data'
import TaskDialog from './task-dialog'
import { MAKE_TASK } from './words'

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
  return (
    <div className="flex flex-col gap-2">
      <div className="flex max-w-prose flex-col gap-2 rounded-md border bg-card px-3 py-2">
        <p>
          <span className="text-muted-foreground">Subject: </span>
          {email.subject}
        </p>
        {email.lines.map((line, index) => (
          <p key={`${String(index)}-${line.text}`}>{line.text}</p>
        ))}
      </div>
      <SourceLine sources={plainSourcesOf(emailIds(email), sources)} />
      <p className="text-caption text-muted-foreground">
        {noUser
          ? NO_USER_LINE
          : 'Contour sends no email itself. Copy it, or make it a task in HubSpot.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={emailText(email)} label="Copy the email" />
        {canTask && !noUser ? (
          <Button
            ref={opener}
            type="button"
            variant="outline"
            size="sm"
            className="touch:h-11"
            onClick={() => {
              setBody(taskBodyOf(deal, email))
              setRun((now) => now + 1)
              setOpen(true)
            }}
          >
            <ListTodo aria-hidden="true" />
            {MAKE_TASK}
          </Button>
        ) : null}
      </div>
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
    </div>
  )
}
