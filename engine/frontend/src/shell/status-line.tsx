/**
 * A project's status line on screen (PLAN-V33 T5-1, choice 33): where it stands, in one short
 * line, from our own data with no AI. Each project draws its own as its `summary`
 * (`AppModule.summary`, loaded late from a file of its own), on the phone Home's "Your work" rows
 * and in the laptop's plain card, which only Deals has. Its rules are in `status-facts.ts`.
 */
import type { ReactNode } from 'react'
import { SKELETON_DELAY_MS, useAfter } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import { NOTHING_NEW } from './home-words'
import { statusOf, type StatusFact } from './status-facts'

/** The line's own text: one line of quiet words, with its bold part in the text's colour. */
export function StatusText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span data-slot="status-line" className={cn('block text-ui text-muted-foreground', className)}>
      {children}
    </span>
  )
}

/** The bold part: the number and what it counts. */
export function StatusStrong({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-foreground">{children}</strong>
}

/**
 * The line's room while it comes: a still grey bar after 200 ms, so a quick answer never flashes
 * it. Hidden from a screen reader, which hears the line once it is there.
 */
export function StatusRoom({ className }: { className?: string }) {
  const shown = useAfter(SKELETON_DELAY_MS)
  return (
    <span
      aria-hidden="true"
      data-slot="status-room"
      className={cn('flex h-5 items-center', className)}
    >
      <span
        className={cn(
          'h-3.5 w-40 max-w-full rounded-md bg-muted',
          shown ? 'animate-in duration-150 fade-in-0' : 'invisible',
        )}
      />
    </span>
  )
}

/** A project's line from its facts, in the order its project gives them. */
export function StatusLine({
  facts,
  className,
}: {
  facts: readonly StatusFact[]
  className?: string
}) {
  const status = statusOf(facts)
  switch (status.kind) {
    case 'pending':
      return <StatusRoom className={className} />
    case 'none':
      return null
    case 'nothing_new':
      return <StatusText className={className}>{NOTHING_NEW}</StatusText>
    case 'fact':
      return (
        <StatusText className={className}>
          <StatusStrong>{status.strong}</StatusStrong> {status.tail}
        </StatusText>
      )
  }
}
