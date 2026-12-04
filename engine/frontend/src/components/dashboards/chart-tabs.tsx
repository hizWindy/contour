/**
 * A report's charts on one screen (PLAN-V31 choice 28, T4-1): one frosted card, the main chart
 * open, and each other chart a tab beside it, named by its title. A chart is drawn only when its
 * tab opens, so the side chart costs nothing until it is clicked.
 *
 * - **The tabs** are the line tabs, with the sliding underline; arrows move between them.
 * - **Each chart comes compact** (`compact` on `FunnelChart`, `BarRows`, `ChartCard`): its tab
 *   shows its title, so the chart says how to read it and draws its rows.
 * - **Too tall for the screen,** a chart scrolls inside the card, never the page.
 * - **A title too long for its tab** ends with "..." and shows whole on hover; a screen reader
 *   hears it whole.
 */
import { useState, type ReactNode } from 'react'
import { TabIndicator } from '@/components/motion/tab-indicator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { DashCard } from './dash-card'
import { CHARTS } from './words'

export interface ChartTab {
  key: string
  /** The chart's title, as the tab's words: "Where new leads stall, last 30 days". */
  title: string
  /** The chart, compact. Drawn only while its tab is open. */
  chart: ReactNode
}

export interface ChartTabsProps {
  /** The main chart first. */
  tabs: readonly ChartTab[]
  /** Another tab opened (its key). */
  onChange?: (key: string) => void
  className?: string
}

export function ChartTabs({ tabs, onChange, className }: ChartTabsProps) {
  const [open, setOpen] = useState<string | null>(null)
  const first = tabs[0]?.key ?? ''
  const shown = open !== null && tabs.some((tab) => tab.key === open) ? open : first
  return (
    <DashCard size="sm" data-slot="chart-tabs" className={cn('min-h-0 gap-0', className)}>
      <Tabs
        value={shown}
        onValueChange={(key) => {
          setOpen(key)
          onChange?.(key)
        }}
        className="min-h-0 flex-1 gap-2"
      >
        <TabsList
          aria-label={CHARTS}
          className="mx-(--card-spacing) w-auto max-w-full shrink-0 justify-start self-stretch"
        >
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.key}
              value={tab.key}
              data-chart={tab.key}
              title={tab.title}
              className="min-w-0 flex-initial px-2"
            >
              <span className="truncate">{tab.title}</span>
              <TabIndicator group="report-charts" active={tab.key === shown} />
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((tab) => (
          <TabsContent
            key={tab.key}
            value={tab.key}
            className="flex min-h-0 flex-col overflow-y-auto px-(--card-spacing) focus-visible:outline-offset-[-2px]"
          >
            {tab.chart}
          </TabsContent>
        ))}
      </Tabs>
    </DashCard>
  )
}
