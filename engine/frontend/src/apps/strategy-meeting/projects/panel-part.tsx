/**
 * A part of a project's panel (PLAN-V38 choice 16): its small heading, then its words. The Status
 * tab's parts and the Win plan tab's share it, so every part of the panel reads alike. A part the
 * list marks, like "In the news", has the mark's icon by its heading.
 */
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function Part({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon?: LucideIcon
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h3 className="flex items-center gap-1.5 text-caption font-semibold text-muted-foreground">
        {Icon ? <Icon aria-hidden="true" className="size-4 shrink-0" /> : null}
        {title}
      </h3>
      {children}
    </section>
  )
}
