/** One quiet line over the days, in any look: what isn't there, and what to do about it. */
import { Info, TriangleAlert } from 'lucide-react'
import { TryAgainButton } from '@/components/try-again-button'
import { useHandFocus } from './booking/hand-focus'
import type { TryAgain } from './failed-days'

function Again({ busy, again, next }: TryAgain) {
  const ref = useHandFocus<HTMLButtonElement>(next)
  return <TryAgainButton ref={ref} busy={busy} onPress={again} />
}

export function Line({
  trouble,
  retry,
  children,
}: {
  /** Something went wrong, and isn't only missing. */
  trouble?: boolean
  retry?: TryAgain
  children: string
}) {
  const Icon = trouble ? TriangleAlert : Info
  return (
    <div
      role="status"
      data-slot="calendar-line"
      className="flex flex-wrap items-center gap-x-3 gap-y-1"
    >
      <p className="flex min-w-0 items-start gap-2 text-ui text-muted-foreground">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {children}
      </p>
      {retry ? <Again {...retry} /> : null}
    </div>
  )
}
