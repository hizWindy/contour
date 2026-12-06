/**
 * An excluded lead's warning (PLAN-V16 T3-4), above the strip: it says why first (Levi's section
 * 3), with its evidence and page, and an Override that asks once, then judges the lead again
 * without the exclusion. That is free and the backend records who did it. An overridden exclusion
 * stays as one quiet line. (The tier headline that was here is the strip's Score since PLAN-V34
 * T4-2, `strip.tsx`.)
 *
 * Every text came from the research or the backend, so it is shown as plain text, and the link
 * goes through `SourceLink`.
 */
import { ShieldOff } from 'lucide-react'
import { toast } from 'sonner'
import { useOverrideExclusion } from '@/api/hooks'
import type { LeadDetail } from '@/api/types'
import { useCanWrite } from '@/auth/can'
import { SourceLink } from '@/components/source-link'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { formatDate } from '@/lib/format'
import { isTier, TIER_LABELS } from '@/lib/labels'
import { toastProblem } from '@/lib/problems'
import { activeExclusion } from './v16-words'

export function ExclusionNotice({ lead }: { lead: LeadDetail }) {
  const override = useOverrideExclusion()
  const canOverride = useCanWrite('lead_finder.results')
  const excluded = lead.excluded
  if (!excluded) {
    return null
  }
  if (!activeExclusion(lead)) {
    return (
      <p className="text-ui text-muted-foreground">
        Exclusion overridden by {excluded.overridden_by}
        {excluded.overridden_at ? ` on ${formatDate(excluded.overridden_at)}` : ''}. It was:{' '}
        {excluded.label}.
      </p>
    )
  }
  return (
    <div
      data-slot="exclusion"
      className="flex flex-col gap-2 rounded-md border border-input px-4 py-3 sm:flex-row sm:items-start sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-2">
        <ShieldOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-ui">
            <span className="font-semibold">Left out: </span>
            {excluded.label}
          </p>
          <p className="max-w-prose text-ui text-muted-foreground">{excluded.evidence}</p>
          {excluded.url ? <SourceLink href={excluded.url} /> : null}
        </div>
      </div>
      {canOverride ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              disabled={override.isPending}
            >
              {override.isPending ? 'Judging again.' : 'Override'}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Override the exclusion?</AlertDialogTitle>
              <AlertDialogDescription>
                {`The rules judge ${lead.company} again without the exclusion (${excluded.label}). It is free: nothing goes to Claude. Your name is saved with the change, and it can't be undone here.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  override.mutate(lead.id, {
                    onSuccess: (judged) => {
                      toast(
                        isTier(judged.tier)
                          ? `${judged.company} judged again: Tier ${TIER_LABELS[judged.tier]}, score ${String(judged.score)}.`
                          : `${judged.company} judged again: score ${String(judged.score)}.`,
                      )
                    },
                    onError: toastProblem,
                  })
                }}
              >
                Override and judge again
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </div>
  )
}
