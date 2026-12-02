/**
 * "Whole team" or "Just me" (PLAN-V30 choice 23), for BD and Sales. It is the motion kit's
 * `Segmented`: one choice from two, with the arrows, Home and End, and the highlight that slides.
 *
 * "Just me" counts the person's own HubSpot records, so it needs their account linked to a HubSpot
 * user (PLAN-V23). Without one it is greyed out, and the reason shows beside it in words and is the
 * group's description for a screen reader: a greyed-out choice never stays unexplained.
 */
import { User, Users } from 'lucide-react'
import { useId } from 'react'
import { Segmented, type SegmentedOption } from '@/components/motion/segmented'
import { cn } from '@/lib/utils'
import type { DashScope } from './types'
import { JUST_ME, SCOPE, WHOLE_TEAM } from './words'

export interface ScopeSwitchProps {
  value: DashScope
  onChange: (scope: DashScope) => void
  /**
   * Why "Just me" can't be picked, or null when it can. For an account with no HubSpot user, pass
   * `NO_HUBSPOT_USER` from ./words.
   */
  justMeReason?: string | null
  className?: string
}

export function ScopeSwitch({ value, onChange, justMeReason, className }: ScopeSwitchProps) {
  const reasonId = useId()
  const options: SegmentedOption<DashScope>[] = [
    { value: 'team', label: WHOLE_TEAM, icon: Users },
    { value: 'me', label: JUST_ME, icon: User, disabled: Boolean(justMeReason) },
  ]
  return (
    <div
      data-slot="scope-switch"
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', className)}
    >
      <Segmented
        options={options}
        value={value}
        onChange={onChange}
        size="sm"
        aria-label={SCOPE}
        aria-describedby={justMeReason ? reasonId : undefined}
      />
      {justMeReason ? (
        <p id={reasonId} className="max-w-prose text-caption text-muted-foreground">
          {justMeReason}
        </p>
      ) : null}
    </div>
  )
}
