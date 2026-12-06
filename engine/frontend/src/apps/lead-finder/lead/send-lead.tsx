/**
 * The lead card's Send to HubSpot (PLAN-V5 D4). It is the card's one Navy button, first in the row
 * (PLAN-V34 T4-3, choice 25): for a lead worth a call, sending it is the next step. It opens the
 * shared preview dialog: the backend reads HubSpot and says what would be written, and nothing is
 * written until a person confirms. A send that didn't finish keeps the button, to try the rest
 * again.
 *
 * Once the lead is in HubSpot, the button becomes "In HubSpot" with an arrow up and to the right,
 * a link to the record that opens in a new tab, and no button on the card is Navy. The arrow is
 * Lucide's icon, not the plan's arrow character: DESIGN.md has no emoji, and its lint reads that
 * character as one. Someone with no HubSpot user sees "In HubSpot" without the link (PLAN-V23
 * T3-4). Only someone who may send sees the button.
 */
import { ArrowUpRight, CircleCheck, Send } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { useLeadHubSpot, usePreviewLeadHubSpot, useSendLeadHubSpot } from '@/api/hooks'
import type { LeadDetail } from '@/api/types'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { SendToHubSpotDialog } from '@/components/hubspot'
import { Button } from '@/components/ui/button'
import { toastProblem } from '@/lib/problems'
import { safeHref } from '@/lib/safe-href'
import { cn } from '@/lib/utils'

const SENT_WORDS = {
  done: 'Sent to HubSpot.',
  partial: 'Part sent. Open it to try the rest again.',
  uncertain: "HubSpot didn't answer. Check HubSpot before trying again.",
  failed: 'Nothing was sent. Try again.',
} as const

/** A sent lead: the link to its HubSpot record, or the words alone when there is no link. */
function InHubSpot({ href, className }: { href: string | null; className?: string }) {
  if (!href) {
    return (
      <span
        data-slot="in-hubspot-sent"
        className={cn('inline-flex h-9 items-center gap-2 px-1 text-ui touch:h-11', className)}
      >
        <CircleCheck aria-hidden="true" className="size-4 text-muted-foreground" />
        In HubSpot
      </span>
    )
  }
  return (
    <Button asChild variant="outline" className={className}>
      <a data-slot="in-hubspot-sent" href={href} target="_blank" rel="noopener noreferrer">
        In HubSpot
        <ArrowUpRight aria-hidden="true" />
        <span className="sr-only">, opens in a new tab</span>
      </a>
    </Button>
  )
}

export interface SendLeadProps {
  lead: LeadDetail
  /** Whether this person may send. Without it, a sent lead still shows its link. */
  canSend?: boolean
  className?: string
}

export function SendLead({ lead, canSend = true, className }: SendLeadProps) {
  const [open, setOpen] = useState(false)
  const existing = useLeadHubSpot(lead.id)
  const preview = usePreviewLeadHubSpot(lead.id)
  const send = useSendLeadHubSpot(lead.id)
  const opens = useOpensHubSpot()
  const write = send.data ?? preview.data ?? existing.data ?? undefined
  // Only a finished write makes a lead `sent` (the backend's `mark_sent`).
  const sent = lead.status === 'sent' || write?.status === 'done'
  if (sent && !open) {
    return <InHubSpot href={opens ? safeHref(write?.hubspot_url) : null} className={className} />
  }
  if (!canSend) {
    return null
  }
  return (
    <>
      <Button
        type="button"
        className={className}
        onClick={() => {
          setOpen(true)
          preview.mutate(undefined)
        }}
      >
        <Send aria-hidden="true" />
        Send to HubSpot
      </Button>
      <SendToHubSpotDialog
        open={open}
        onOpenChange={setOpen}
        company={lead.company}
        write={write}
        loading={preview.isPending}
        error={preview.error}
        sending={send.isPending}
        onConfirm={() => {
          if (!write) return
          send.mutate(write.id, {
            onSuccess: (result) => {
              const words =
                result.status in SENT_WORDS
                  ? SENT_WORDS[result.status as keyof typeof SENT_WORDS]
                  : null
              if (words) toast(words)
            },
            onError: toastProblem,
          })
        }}
      />
    </>
  )
}
