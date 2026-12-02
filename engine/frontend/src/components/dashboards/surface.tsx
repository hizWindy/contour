/**
 * The ground of a dashboard (PLAN-V30 T3-3, Decided in chat 6): soft colour fields and contour
 * lines behind the frosted cards. The page puts its dashboard inside it; the cards (`DashCard` and
 * every piece built on it) blur what is behind them.
 *
 * - **The fields** are three families of contour rings (surface-art.ts): Mist at the top right,
 *   Eucalyptus on the left, Sand at the bottom right. Flat tints in steps, never a blend.
 * - **Decoration only:** hidden from screen readers, never in the way of a click, left out when
 *   printing and in the computer's high contrast mode. It never moves.
 * - **No sideways scroll:** the layer reaches into the page's own padding (16px, 24px from a
 *   tablet up) and cuts the fields at its edge, so it is never wider than the page.
 * - **It fills the page's height** (`flex-1` in the page's column), so a short dashboard never
 *   shows the fields' lower edge in the middle of the screen.
 * - **Text straight on a field** (between cards) is the ink or the quieter ink, which keep 4.5:1
 *   there. Links and other accent text belong on a card (dashboard-glass.test.ts).
 */
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { FIELDS, RING_OPACITY, VIEW_HEIGHT, VIEW_WIDTH, type Field } from './surface-art'

/**
 * Where each field sits: Mist behind the top right (the answer and the numbers), Eucalyptus behind
 * the left of the charts, Sand behind the bottom right (Do next). Mist starts at the top and Sand
 * ends at the bottom, so no ring is cut across the page; the fields run off only at its sides.
 * Written out whole, so Tailwind finds each class.
 */
const PLACES: Readonly<Record<string, string>> = {
  mist: 'top-0 -right-48 w-[64rem]',
  eucalyptus: 'top-[30rem] -left-72 w-[56rem]',
  sand: 'bottom-0 right-16 w-[60rem]',
}

const FILLS: Readonly<Record<Field['tone'], string>> = {
  1: 'fill-dash-field-1',
  2: 'fill-dash-field-2',
  3: 'fill-dash-field-3',
}

function FieldArt({ field }: { field: Field }) {
  return (
    <svg
      viewBox={`0 0 ${VIEW_WIDTH.toString()} ${VIEW_HEIGHT.toString()}`}
      focusable="false"
      data-field={field.key}
      className={cn('absolute h-auto max-w-none', PLACES[field.key])}
    >
      {field.rings.map((path, index) => (
        <path
          key={index}
          d={path}
          className={cn(FILLS[field.tone], 'stroke-border')}
          fillOpacity={RING_OPACITY}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

export interface DashboardSurfaceProps {
  children: ReactNode
  className?: string
}

export function DashboardSurface({ children, className }: DashboardSurfaceProps) {
  return (
    <div
      data-slot="dashboard-surface"
      className={cn('relative isolate flex min-w-0 flex-1 flex-col gap-6', className)}
    >
      <div
        aria-hidden="true"
        data-slot="dashboard-fields"
        className="pointer-events-none absolute -inset-4 -z-10 overflow-hidden sm:-inset-6 print:hidden forced-colors:hidden"
      >
        {FIELDS.map((field) => (
          <FieldArt key={field.key} field={field} />
        ))}
      </div>
      {children}
    </div>
  )
}
