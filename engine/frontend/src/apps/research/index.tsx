/**
 * Research (PLAN-V29 T3-3 and T4-2, choice 18), at `/research`: the box, "Research a company", then
 * two views as tabs: Reports, every research, and My accounts (`?view=accounts`), my HubSpot
 * companies most worth a call this month. A report opens on its own page (`report.tsx`).
 *
 * Behind the Research tick: anyone else gets "Not open to you". The box (`box.tsx`) holds the
 * page's one Navy button, the next step for the company asked about; Reports (`reports.tsx`) and
 * My accounts (`accounts.tsx`) have none, so a list never shows a row of Navy buttons.
 *
 * The view is in the address, so Back and a link keep it. Only the open view asks the server. The
 * tabs are drawn as Call logs' are: a line, with the underline sliding to the open one.
 */
import { Telescope } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { FeatureGuard } from '@/auth/guard'
import { TabIndicator } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { MY_ACCOUNTS } from './account-words'
import { MyAccounts } from './accounts'
import { ResearchBox } from './box'
import { readView, writeView, type ResearchView } from './params'
import { Reports } from './reports'
import { RESEARCH_DESCRIPTION, RESEARCH_NAME, REPORTS_TITLE, VIEWS_LABEL } from './words'

const VIEWS: readonly { value: ResearchView; label: string }[] = [
  { value: 'reports', label: REPORTS_TITLE },
  { value: 'accounts', label: MY_ACCOUNTS },
]

function ResearchContent() {
  const onPhone = useMediaQuery(PHONE)
  const [params, setParams] = useSearchParams()
  const view = readView(params)
  return (
    <>
      <PageHeader
        icon={Telescope}
        tone="companies"
        title={RESEARCH_NAME}
        description={onPhone ? undefined : RESEARCH_DESCRIPTION}
      />
      <ResearchBox />
      <Tabs
        value={view}
        onValueChange={(next) => {
          setParams((current) => writeView(current, next === 'accounts' ? 'accounts' : 'reports'), {
            replace: true,
            preventScrollReset: true,
          })
        }}
        className="gap-4"
      >
        <TabsList aria-label={VIEWS_LABEL} className="w-full justify-start">
          {VIEWS.map((item) => (
            <TabsTrigger
              key={item.value}
              value={item.value}
              className="flex-none touch:min-h-11 focus-visible:outline-offset-[-2px]"
            >
              {item.label}
              <TabIndicator group="research-views" active={view === item.value} />
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="reports" className="min-w-0">
          <Reports />
        </TabsContent>
        <TabsContent value="accounts" className="min-w-0">
          <MyAccounts />
        </TabsContent>
      </Tabs>
    </>
  )
}

export default function ResearchPage() {
  return (
    <FeatureGuard feature="companies.research" page={RESEARCH_NAME}>
      <ResearchContent />
    </FeatureGuard>
  )
}
