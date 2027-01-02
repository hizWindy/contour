import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { TONE_CLASSES, type ProjectTone } from '@/shell/tone'

export interface PageHeaderProps {
  /** The page title. It is the page's one `h1`. */
  title: string
  /** One plain sentence under the title. */
  description?: ReactNode
  /** A row of badges under the line, like a lead's result and status (PLAN-V34 T4-2). */
  meta?: ReactNode
  /** Buttons for the page, on the right. */
  actions?: ReactNode
  /**
   * A line the whole width of the header, under the title and the buttons, like Calendar's facts
   * (PLAN-V41 T2-5). For more than the title's column has room for: the buttons stay beside the
   * title. It takes the description's place.
   */
  below?: ReactNode
  /**
   * More classes for the actions' box, like Reporting's one-line title row (`min-w-0 flex-1`), where
   * the box takes the room the title leaves.
   */
  actionsClassName?: string
  /** The page's icon from the menu, in a tile beside the title. */
  icon?: LucideIcon
  /** The project's colour for that tile (DESIGN.md "Project colour"). Without it the tile is Stone. */
  tone?: ProjectTone
  className?: string
}

/**
 * The title of a page: 24px semibold, with an optional line under it and actions at the end. It
 * sits on a band of faint glass (PLAN-V26 T5-1) that reaches 12px past the content on each side,
 * so the title stays in line with the page under it.
 *
 * A word longer than the line breaks (PLAN-V40 T4-5): a company named like a web address,
 * "sampleworkplacestrategygroup.com.au", made a phone's page scroll sideways. `break-words` only
 * acts on a word that can't fit a line by itself, so a title of normal words wraps as before.
 */
export function PageHeader({
  title,
  description,
  meta,
  actions,
  actionsClassName,
  below,
  icon: Icon,
  tone,
  className,
}: PageHeaderProps) {
  return (
    <header
      data-slot="page-header"
      className={cn(
        'glass-band -mx-3 flex flex-wrap items-start justify-between gap-4 rounded-lg px-3 py-3',
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        {Icon ? (
          <span
            aria-hidden="true"
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-lg',
              tone ? TONE_CLASSES[tone].tile : 'bg-secondary text-muted-foreground',
            )}
          >
            <Icon className="size-5" />
          </span>
        ) : null}
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-title font-semibold text-balance break-words text-foreground">
            {title}
          </h1>
          {description ? (
            <p className="max-w-prose text-ui text-pretty break-words text-muted-foreground">
              {description}
            </p>
          ) : null}
          {meta ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">{meta}</div>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className={cn('flex flex-wrap items-center gap-2', actionsClassName)}>{actions}</div>
      ) : null}
      {below ? (
        // In line with the title, past the icon's tile. A phone gives it the whole width.
        <div className={cn('-mt-3 min-w-0 basis-full touch:-mb-2', Icon && 'sm:pl-13')}>
          {below}
        </div>
      ) : null}
    </header>
  )
}
