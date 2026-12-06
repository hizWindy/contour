/**
 * One lead on its own page, so it can be shared. Results also shows it in a side panel. A back
 * button above the title returns to where the person came from (the list, a run, a search).
 *
 * The open tab is in the address (PLAN-V34 choice 28): `/leads/{id}?tab=who` opens on Who to
 * call, and a link can open the card on any tab. A tab change replaces the address, so Back still
 * returns to where the person came from, never to the tab before. After a Delete, the page goes
 * back there too (PLAN-V34 choice 9).
 */
import { Table2 } from 'lucide-react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useLead } from '@/api/hooks'
import { FeatureGuard } from '@/auth/guard'
import { BackButton } from '@/components/back-button'
import { PendingDetail } from '@/components/skeletons'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { LeadBadges } from './card/header'
import { cardTab, FIRST_TAB, type CardTabId } from './card/tabs'
import { identityLine } from './card/top-words'
import { LeadCardView } from './lead-card-view'

function LeadContent() {
  const { leadId = '' } = useParams()
  const lead = useLead(leadId, { missingIsPage: true })
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  // A page the site opened itself has a key, as for Back: the first page of a visit has "default".
  const opened = useLocation().key !== 'default'
  const tab = cardTab(params.get('tab'))
  const changeTab = (next: CardTabId): void => {
    setParams(
      (current) => {
        const changed = new URLSearchParams(current)
        if (next === FIRST_TAB) {
          changed.delete('tab')
        } else {
          changed.set('tab', next)
        }
        return changed
      },
      { replace: true, preventScrollReset: true },
    )
  }
  if (lead.error) {
    return (
      <>
        <BackButton fallbackTo="/results" fallbackLabel="Results" />
        <PageHeader title="Lead" />
        <ErrorState
          error={lead.error}
          context="This lead couldn't be loaded."
          onRetry={() => void lead.refetch()}
        />
      </>
    )
  }
  if (!lead.data) {
    return (
      <>
        <BackButton fallbackTo="/results" fallbackLabel="Results" />
        <PendingDetail label="Loading the lead." />
      </>
    )
  }
  return (
    <>
      <BackButton fallbackTo="/results" fallbackLabel="Results" />
      <PageHeader
        icon={Table2}
        tone="lead"
        title={lead.data.company}
        description={identityLine(lead.data)}
        meta={<LeadBadges lead={lead.data} />}
      />
      <LeadCardView
        lead={lead.data}
        tab={tab}
        onTabChange={changeTab}
        onDeleted={() => {
          // Back where the person came from, like Back; from a link, to Results.
          void (opened ? navigate(-1) : navigate('/results'))
        }}
      />
    </>
  )
}

export default function LeadPage() {
  return (
    <FeatureGuard feature="lead_finder.results" page="Results">
      <LeadContent />
    </FeatureGuard>
  )
}
