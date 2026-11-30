/**
 * Research (PLAN-V29 T3-3, choice 18), at `/research`: the box, "Research a company", then Reports.
 * A report opens on its own page (`report.tsx`). My accounts joins as a second view in Part 4.
 *
 * Behind the Research tick: anyone else gets "Not open to you". The box (`box.tsx`) holds the
 * page's one Navy button, the next step for the company asked about; Reports (`reports.tsx`) has
 * none, so a list of reports never shows a row of Navy buttons.
 */
import { Telescope } from 'lucide-react'
import { FeatureGuard } from '@/auth/guard'
import { PageHeader } from '@/components/page-header'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { ResearchBox } from './box'
import { Reports } from './reports'
import { RESEARCH_DESCRIPTION, RESEARCH_NAME } from './words'

function ResearchContent() {
  const onPhone = useMediaQuery(PHONE)
  return (
    <>
      <PageHeader
        icon={Telescope}
        tone="companies"
        title={RESEARCH_NAME}
        description={onPhone ? undefined : RESEARCH_DESCRIPTION}
      />
      <ResearchBox />
      <Reports />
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
