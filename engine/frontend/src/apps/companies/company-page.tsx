/**
 * One company on its own page (PLAN-V10 B5), at /companies/:key, so it can be shared. The same view
 * as the dialog on the Companies page, across the whole page (PLAN-V40 T4-1: two columns once its
 * box has room, the work on the left and the facts on the right, up to the app's 1440px), and the
 * same "Prep a call", which opens the prep panel on the right. On a phone (PLAN-V10 G1) "Prep a
 * call" is a full-width button that stays at the bottom of the screen, and the facts are folded
 * closed under the work (PLAN-V40 T4-3). With call notes on (PLAN-V17 T3-5), "Log call" sits
 * beside it, and opens Log call's note view in the panel, which asks who the call was with.
 *
 * The bar at the bottom of a phone is there from the first frame, its buttons greyed out until
 * the company is in (PLAN-V33 T5-4): pinned late, it would hide the Menu and bring the top bar's
 * menu button in after the page had opened, and the page's top would jump. "Log call" holds its
 * place while call notes say whether they are on (they usually are), and goes if they are off.
 *
 * `?prep=1` opens the prep panel as the page opens (PLAN-V27 T4-2: the Assistant's "Research
 * Northwind" on a HubSpot company that isn't quiet opens its call prep). The address then drops
 * it, so Back and a reload don't open the panel again. Without call prep, it is ignored.
 */
import { Building2, NotebookPen, PhoneCall } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useCompany } from '@/api/hooks'
import { useCallNoteOptions } from '@/api/hooks/call-notes'
import type { CompanyDetail, CompanyPerson } from '@/api/types'
import { useCan, useCanWrite } from '@/auth/can'
import { FeatureGuard } from '@/auth/guard'
import { BackButton } from '@/components/back-button'
import { ErrorState } from '@/components/error-state'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { useBarRoom } from '@/lib/use-bar-room'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { LOG_CALL } from './call-notes/words'
import { CompanyActions } from './company-dialog'
import { CompanyView, CompanyViewPending } from './company-view'
import { companyPlace } from './words'
import type { PrepTarget } from './prep-box'
import { PrepSheet } from './prep-sheet'

function CompanyPageContent() {
  const { key = '' } = useParams()
  const company = useCompany(key)
  const [prep, setPrep] = useState<PrepTarget | null>(null)
  const phone = useMediaQuery(PHONE)
  const canPrep = useCan('companies.call_prep')
  const canLogNotes = useCanWrite('companies.call_logs')
  // The bar at the bottom of a phone: what the keyboard lands on scrolls above it.
  const barRoom = useBarRoom()
  // `?prep=1`: the prep panel opens once the company is in (set while drawing, once a company),
  // and the address drops it.
  const [params, setParams] = useSearchParams()
  const askedPrep = params.get('prep') === '1'
  const detail = company.data
  const [prepOpened, setPrepOpened] = useState<string | null>(null)
  if (askedPrep && detail && prepOpened !== detail.key) {
    setPrepOpened(detail.key)
    if (canPrep) setPrep({ companyKey: detail.key, companyName: detail.name, person: null })
  }
  useEffect(() => {
    if (!askedPrep || !detail) return
    setParams(
      (now) => {
        const next = new URLSearchParams(now)
        next.delete('prep')
        return next
      },
      { replace: true, preventScrollReset: true },
    )
  }, [askedPrep, detail, setParams])
  const prepCall = (detail: CompanyDetail, person: CompanyPerson | null): void => {
    setPrep({
      companyKey: detail.key,
      companyName: detail.name,
      person: person ? { id: person.id, name: person.name, title: person.title } : null,
    })
  }
  const noteOptions = useCallNoteOptions(canLogNotes)
  const notesOn = noteOptions.data?.enabled === true && canLogNotes
  // On a phone's bar: Log call's place, while call notes load too (greyed out until they say).
  const logInBar = canLogNotes && (noteOptions.data?.enabled ?? noteOptions.isPending)
  const barShown = phone && !company.error && (canPrep || logInBar)
  const logCall =
    notesOn && company.data
      ? () => {
          setPrep({
            companyKey: company.data.key,
            companyName: company.data.name,
            person: null,
            note: true,
          })
        }
      : undefined
  return (
    <>
      <BackButton fallbackTo="/companies" fallbackLabel="Companies" />
      <PageHeader
        icon={Building2}
        tone="companies"
        title={company.data?.name ?? 'Company'}
        description={
          company.data
            ? companyPlace(company.data) || 'What we know about this company.'
            : 'What we know about this company.'
        }
        actions={
          company.data ? (
            <CompanyActions
              company={company.data}
              // On a phone "Prep a call" and "Log call" are the buttons at the bottom instead.
              onPrep={
                phone || !canPrep
                  ? undefined
                  : () => {
                      prepCall(company.data, null)
                    }
              }
              onLogCall={phone ? undefined : logCall}
            />
          ) : null
        }
      />
      {barShown ? (
        <div
          ref={barRoom}
          data-slot="prep-bar"
          className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t bg-popover p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {logInBar ? (
            <Button type="button" variant="outline" size="lg" disabled={!logCall} onClick={logCall}>
              <NotebookPen aria-hidden="true" />
              {LOG_CALL}
            </Button>
          ) : null}
          {canPrep ? (
            <Button
              type="button"
              size="lg"
              className="min-w-0 flex-1"
              disabled={!detail}
              onClick={() => {
                if (detail) prepCall(detail, null)
              }}
            >
              <PhoneCall aria-hidden="true" />
              Prep a call
            </Button>
          ) : null}
        </div>
      ) : null}
      {/* The whole width of the page: the view lays itself out by its own box (two columns once it
          has room). On a phone the page ends above the buttons at the bottom. */}
      <div data-slot="company-page" className="max-sm:pb-20">
        {company.error ? (
          <ErrorState
            error={company.error}
            context="This company couldn't be loaded."
            onRetry={() => void company.refetch()}
          />
        ) : company.data ? (
          // A new view for each company, as the dialog has: "Show all", "More" and an opened fold
          // never carry over to the next one, which React Router shows in this same page.
          <div key={company.data.key} className="animate-in duration-150 fade-in-0">
            <CompanyView
              company={company.data}
              onPrep={
                canPrep
                  ? (person) => {
                      prepCall(company.data, person)
                    }
                  : undefined
              }
            />
          </div>
        ) : (
          <CompanyViewPending />
        )}
      </div>
      <PrepSheet
        target={prep}
        onClose={() => {
          setPrep(null)
        }}
        onChangeTarget={setPrep}
        // This page is the company already: "Company info" brings it back into view.
        onOpenCompany={() => {
          setPrep(null)
        }}
      />
    </>
  )
}

export default function CompanyPage() {
  return (
    <FeatureGuard feature="companies.companies" page="Companies">
      <CompanyPageContent />
    </FeatureGuard>
  )
}
