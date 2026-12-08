/**
 * A box whose height follows its content on a spring, the way a list opens on an iPhone
 * (Al-khair, 8 Dec 2026: "very smooth like iOS"). When what is inside changes, the box grows on
 * `smooth` and shrinks on `snappy`, so closing is quicker than opening, and what sits under the
 * box glides instead of jumping. With reduced motion the height changes at once.
 *
 * It measures its content with a ResizeObserver and animates its own height to match. That is the
 * one agreed exception to "only transform and opacity move" (DESIGN.md "Motion"): for a box a
 * person opens or closes, like the Industries card's tick list on Start a run, never for a list
 * that updates by itself. The box is 4px bigger than its content on every side (a negative margin,
 * given back as padding), so a focus ring at the edge is never cut.
 */
import { m } from 'motion/react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { INSTANT, springs } from './springs'
import { useStill } from './use-still'

interface Size {
  height: number | 'auto'
  /** Bigger than before: `smooth`. Smaller: `snappy`. */
  grew: boolean
  /** The first measure, when the box first shows: no animation. */
  first: boolean
}

export interface SmoothHeightProps {
  children: ReactNode
  className?: string
}

export function SmoothHeight({ children, className }: SmoothHeightProps) {
  const inner = useRef<HTMLDivElement>(null)
  const last = useRef<number | null>(null)
  const [size, setSize] = useState<Size>({ height: 'auto', grew: true, first: true })
  const still = useStill()

  useLayoutEffect(() => {
    const node = inner.current
    if (!node || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => {
      const height = node.offsetHeight
      const before = last.current
      last.current = height
      if (before !== height) {
        setSize({ height, grew: before === null || height > before, first: before === null })
      }
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [])

  const transition = still || size.first ? INSTANT : size.grew ? springs.smooth : springs.snappy
  return (
    <m.div
      data-slot="smooth-height"
      initial={false}
      animate={{ height: size.height }}
      transition={transition}
      className={cn('-m-1 overflow-hidden', className)}
    >
      <div ref={inner} className="p-1">
        {children}
      </div>
    </m.div>
  )
}
