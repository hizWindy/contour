/**
 * A claim's step and its flags, drawn one way on both pages (PLAN-V35 T2-3, choices 15 and 17;
 * DESIGN.md: a status is never colour alone, and a badge is never a pill).
 *
 * - **The step** is a badge with its icon and the server's word. Colour is kept for the two steps
 *   that mean something for the reader: Paid is Olive (done), and Sent back is Ochre (it needs its
 *   person). Sent and Approved are plain outlines, and Withdrawn is the quiet grey outline.
 * - **A flag** is an Ochre badge with its own icon and the server's words ("No receipt", "Over the
 *   limit", "Waiting 8 days"): a warning for the approver, and never a result.
 */
import {
  BadgeCheck,
  Check,
  CircleDollarSign,
  CircleMinus,
  Hourglass,
  ReceiptText,
  Send,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import type { Claim, ClaimFlag, ClaimStatus } from '@/api/hooks/finance'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

type BadgeLook = 'outline' | 'pass' | 'review' | 'drop'

const STATUS_LOOK: Readonly<Record<ClaimStatus, { icon: LucideIcon; variant: BadgeLook }>> = {
  sent: { icon: Send, variant: 'outline' },
  approved: { icon: Check, variant: 'outline' },
  paid: { icon: BadgeCheck, variant: 'pass' },
  sent_back: { icon: Undo2, variant: 'review' },
  withdrawn: { icon: CircleMinus, variant: 'drop' },
}

const FLAG_ICONS: Readonly<Record<ClaimFlag, LucideIcon>> = {
  no_receipt: ReceiptText,
  over_limit: CircleDollarSign,
  waiting: Hourglass,
}

/** The claim's step: its icon and the server's word. */
export function ClaimStatusBadge({
  claim,
  className,
}: {
  claim: Pick<Claim, 'status' | 'status_word'>
  className?: string
}) {
  const look = STATUS_LOOK[claim.status]
  const Icon = look.icon
  return (
    <Badge variant={look.variant} data-slot="claim-status" className={className}>
      <Icon aria-hidden="true" />
      {claim.status_word}
    </Badge>
  )
}

/** The claim's flags, each with its icon and words. Nothing with none. */
export function ClaimFlags({
  claim,
  className,
}: {
  claim: Pick<Claim, 'flags' | 'flag_words'>
  className?: string
}) {
  if (claim.flags.length === 0) return null
  return (
    <span data-slot="claim-flags" className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {claim.flags.map((flag, index) => {
        const Icon = FLAG_ICONS[flag]
        return (
          <Badge key={flag} variant="review">
            <Icon aria-hidden="true" />
            {claim.flag_words[index] ?? ''}
          </Badge>
        )
      })}
    </span>
  )
}
