/**
 * One lead's card (PLAN-V6, F2). The lead page shows it, and the Results page shows the same card
 * in its side panel (`compact`).
 *
 * - At the top, the warnings when they apply (card/warnings.tsx), the strip of five key numbers
 *   (card/strip.tsx, PLAN-V34 T4-2) and the actions. The name, the badges and the day it was found
 *   are in the page's header (card/header.tsx), or the side panel's.
 * - Under it, the details in tabs, one file each in card/: Overview, Facts, Signs, Score and rules,
 *   HubSpot and look-alikes, Findings (called Research until PLAN-V29 T3-4: the menu has a Research
 *   tab now, and Findings links to this card's report there). The arrow keys move between the tabs.
 *   The tab stays when the side panel moves to another lead, so a person can compare the same tab
 *   across leads.
 *
 * Every text came from a web page or from Claude, so all of it is rendered as plain text, and every
 * link goes through `SourceLink` (http and https only, opens in a new tab, shows the host).
 */
import { useState, type ComponentType } from 'react'
import type { LeadDetail } from '@/api/types'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { Actions } from './card/actions'
import { FactsTab } from './card/tab-facts'
import { HubSpotTab } from './card/tab-hubspot'
import { OverviewTab } from './card/tab-overview'
import { FindingsTab } from './card/tab-research'
import { ScoreTab } from './card/tab-score'
import { SignsTab } from './card/tab-signs'
import { Strip } from './card/strip'
import { Warnings } from './card/warnings'

interface CardTab {
  id: string
  label: string
  Body: ComponentType<{ lead: LeadDetail }>
  /** Two sections that sit side by side on a wide page. */
  pair: boolean
}

const TABS: readonly CardTab[] = [
  { id: 'overview', label: 'Overview', Body: OverviewTab, pair: true },
  { id: 'facts', label: 'Facts', Body: FactsTab, pair: false },
  { id: 'signs', label: 'Signs', Body: SignsTab, pair: false },
  { id: 'score', label: 'Score and rules', Body: ScoreTab, pair: true },
  { id: 'hubspot', label: 'HubSpot and look-alikes', Body: HubSpotTab, pair: true },
  { id: 'findings', label: 'Findings', Body: FindingsTab, pair: true },
]

export interface LeadCardViewProps {
  lead: LeadDetail
  /** For the side panel: no title (the panel has one), and each tab in one column. */
  compact?: boolean
}

export function LeadCardView({ lead, compact = false }: LeadCardViewProps) {
  const [tab, setTab] = useState(TABS[0]?.id ?? 'overview')
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <Warnings lead={lead} />
        <Strip
          lead={lead}
          onOpenWho={() => {
            setTab('overview')
          }}
        />
        <Actions lead={lead} />
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        {/* One row that scrolls sideways when the screen is too narrow, never two rows. */}
        <TabsList
          aria-label="Lead details"
          className="w-full justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] touch:h-11 [&::-webkit-scrollbar]:hidden"
        >
          {TABS.map((item) => (
            <TabsTrigger
              key={item.id}
              value={item.id}
              className="flex-none group-data-horizontal/tabs:after:bottom-0"
            >
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {TABS.map(({ id, Body, pair }) => (
          <TabsContent key={id} value={id} className="mt-2 min-w-0">
            {/* grid-cols-1 keeps a wide table inside its card, where it scrolls on its own. */}
            <div className={cn('grid grid-cols-1 gap-6', pair && !compact && 'xl:grid-cols-2')}>
              <Body lead={lead} />
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
