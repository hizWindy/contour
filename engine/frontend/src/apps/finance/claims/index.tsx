/**
 * My claims (PLAN-V35 T2-3, choices 4 and 12 to 14): the page anyone signed in opens, a Viewer
 * too. It needs no tick, so it has no guard of its own: the menu shows it when sign-in's
 * `open_apps` names Finance.
 *
 * - **New claim** is the page's one Navy button. It opens the form in a panel (a sheet from the
 *   bottom on a phone). What is typed stays in the page while the panel is shut by mistake; it is
 *   cleared once the claim is sent, or on Cancel.
 * - **After a claim is sent** the panel closes and the list shows every step from its first page,
 *   so the new claim is at the top whatever filter was on.
 * - **The list,** newest first, by step: All, Sent, Approved, Paid, Sent back and Withdrawn. The
 *   step and the page are in the address, and a change of step adds a step for Back.
 * - **One claim** opens in its panel, at `?claim=<id>`; the New claim form is `?new=1`, which is
 *   where Home's and Ctrl+K's "New claim" go. Both replace the address, so Back leaves the page.
 * - **States:** a still skeleton of rows the size of the real ones, "No claims yet." with what to
 *   do next, "No claims at this step." with a way back to all of them, a failure in plain words
 *   with Try again, and "Claims need an account" where sign-in is off: a claim would belong to
 *   nobody, so nothing is asked of the server and New claim isn't offered.
 */
import { Plus, ReceiptText, UserRound } from 'lucide-react'
import { useRef, useState, type Ref } from 'react'
import { useSearchParams } from 'react-router'
import { isApiProblem } from '@/api/client'
import { useMe } from '@/api/hooks/auth'
import {
  CLAIMS_PAGE,
  useClaimForm,
  useMyClaims,
  type ClaimFormInfo,
  type ClaimStatus,
} from '@/api/hooks/finance'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Segmented } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import { Pager } from '@/components/pager'
import { Pending, PendingForm } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  CLAIM_STATUSES,
  myClaimsQuery,
  readMyClaims,
  writeMyClaims,
  type MyClaimsAddress,
} from '../address'
import {
  ALL_STEPS,
  CLAIMS_FAILED,
  FORM_INTRO,
  LOADING_CLAIMS,
  MY_CLAIMS,
  MY_CLAIMS_PURPOSE,
  NEW_CLAIM,
  NO_ACCOUNT_NEXT,
  NO_ACCOUNT_TITLE,
  NO_CLAIMS,
  NO_CLAIMS_AT_STEP,
  NO_CLAIMS_NEXT,
  SHOW_ALL_MINE,
  STATUS_WORDS,
  STEP_LABEL,
} from '../words'
import { ClaimPanel } from './claim-panel'
import { NewClaimForm } from './form'
import { emptyForm, type FormValue } from './form-value'
import { useClosePanel } from './panel-close'
import { ClaimRow, ClaimRowSkeleton } from './row'
import { PanelShell } from './shell'

type Step = ClaimStatus | 'all'

const STEPS: readonly { value: Step; label: string }[] = [
  { value: 'all', label: ALL_STEPS },
  ...CLAIM_STATUSES.map((status) => ({ value: status, label: STATUS_WORDS[status] })),
]

/** The server's "Sign in first": sign-in is off, so there is nobody for a claim to belong to. */
function isNoAccount(error: unknown): boolean {
  return isApiProblem(error) && error.code === 'no_account'
}

/** The row's link, to give the focus back to as its claim's panel closes. */
function rowLink(id: string | null): HTMLElement | null {
  if (id === null) return null
  return document.querySelector<HTMLElement>(`[data-claim-row="${CSS.escape(id)}"] a`)
}

export default function MyClaimsPage() {
  const signIn = useMe().data
  const off = signIn?.state === 'off'
  const [params, setParams] = useSearchParams()
  const address = readMyClaims(params)
  const info = useClaimForm(!off)
  const list = useMyClaims(myClaimsQuery(address), !off)
  // What is typed in the New claim form, kept while its panel is shut.
  const [draft, setDraft] = useState<FormValue>(() => emptyForm())
  // A claim was just sent: as the form closes, the list goes back to every step's first page.
  const justSent = useRef(false)
  // The claim opened last: its row gets the focus back as the panel closes.
  const [lastClaim, setLastClaim] = useState(address.claim)
  if (address.claim !== null && address.claim !== lastClaim) setLastClaim(address.claim)
  const newButton = useRef<HTMLButtonElement>(null)

  const noAccount =
    off || info.data?.can_send === false || isNoAccount(list.error) || isNoAccount(info.error)

  const change = (next: Partial<MyClaimsAddress>, replace: boolean): void => {
    setParams((current) => writeMyClaims(current, next), { replace, preventScrollReset: true })
  }

  const openForm = (): void => {
    change({ form: true, claim: null }, true)
  }

  const page = list.data
  const known = page?.items.find((claim) => claim.id === address.claim)
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={MY_CLAIMS}
        description={MY_CLAIMS_PURPOSE}
        icon={ReceiptText}
        actions={noAccount ? undefined : <NewClaimButton ref={newButton} onClick={openForm} />}
      />

      {noAccount ? (
        <EmptyState icon={UserRound} title={NO_ACCOUNT_TITLE} description={NO_ACCOUNT_NEXT} />
      ) : (
        <section aria-label={MY_CLAIMS} className="flex flex-col gap-4">
          <Segmented<Step>
            aria-label={STEP_LABEL}
            // Six steps are wider than a phone: the row scrolls sideways there.
            scroll
            options={STEPS}
            value={address.status ?? 'all'}
            onChange={(step) => {
              change({ status: step === 'all' ? null : step, page: 1 }, false)
            }}
          />
          {list.isPending ? (
            <Pending label={LOADING_CLAIMS}>
              <ul className="divide-y rounded-lg border bg-card">
                {Array.from({ length: 4 }, (_, index) => (
                  <ClaimRowSkeleton key={index} />
                ))}
              </ul>
            </Pending>
          ) : list.isError ? (
            <ErrorState
              error={list.error}
              context={CLAIMS_FAILED}
              onRetry={() => {
                void list.refetch()
              }}
            />
          ) : page && page.items.length > 0 ? (
            <>
              <ul
                data-slot="claims"
                aria-busy={list.isPlaceholderData || undefined}
                className={cn(
                  'divide-y overflow-hidden rounded-lg border bg-card transition-opacity duration-150',
                  list.isPlaceholderData && 'opacity-60',
                )}
              >
                {page.items.map((claim) => (
                  <ClaimRow
                    key={claim.id}
                    claim={claim}
                    search={`?${writeMyClaims(params, { claim: claim.id, form: false }).toString()}`}
                    open={claim.id === address.claim}
                  />
                ))}
              </ul>
              {page.total > CLAIMS_PAGE ? (
                <Pager
                  page={{ pageIndex: address.page - 1, pageSize: CLAIMS_PAGE, total: page.total }}
                  onPageChange={(index) => {
                    change({ page: index + 1 }, false)
                  }}
                />
              ) : null}
            </>
          ) : address.status !== null || address.page > 1 ? (
            <EmptyState
              title={NO_CLAIMS_AT_STEP}
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    change({ status: null, page: 1 }, false)
                  }}
                >
                  {SHOW_ALL_MINE}
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={ReceiptText}
              title={NO_CLAIMS}
              description={NO_CLAIMS_NEXT}
              action={<NewClaimButton quiet onClick={openForm} />}
            />
          )}
        </section>
      )}

      <PanelShell
        open={address.form && !noAccount}
        onClose={() => {
          const sent = justSent.current
          justSent.current = false
          change(sent ? { form: false, status: null, page: 1 } : { form: false }, true)
        }}
        title={NEW_CLAIM}
        description={FORM_INTRO}
        slot="new-claim"
        returnFocus={() => newButton.current}
      >
        {info.data ? (
          <NewClaimBody
            info={info.data}
            draft={draft}
            onDraft={setDraft}
            onSent={() => {
              justSent.current = true
              setDraft(emptyForm())
            }}
          />
        ) : info.isError ? (
          <ErrorState
            error={info.error}
            context={CLAIMS_FAILED}
            onRetry={() => {
              void info.refetch()
            }}
          />
        ) : (
          <PendingForm label={LOADING_CLAIMS} />
        )}
      </PanelShell>

      <ClaimPanel
        claimId={noAccount ? null : address.claim}
        known={known}
        view="mine"
        onClose={() => {
          change({ claim: null }, true)
        }}
        returnFocus={() => rowLink(lastClaim)}
      />
    </div>
  )
}

/** "New claim": the page's one Navy button, and a quiet one in the empty list. */
function NewClaimButton({
  ref,
  quiet = false,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>
  quiet?: boolean
  onClick: () => void
}) {
  return (
    <Button ref={ref} type="button" variant={quiet ? 'outline' : 'default'} onClick={onClick}>
      <Plus aria-hidden="true" />
      {NEW_CLAIM}
    </Button>
  )
}

/** The form in its panel: once sent, or on Cancel, the panel closes its own way. */
function NewClaimBody({
  info,
  draft,
  onDraft,
  onSent,
}: {
  info: ClaimFormInfo
  draft: FormValue
  onDraft: (value: FormValue) => void
  onSent: () => void
}) {
  const close = useClosePanel()
  return (
    <NewClaimForm
      value={draft}
      onChange={onDraft}
      info={info}
      onSent={() => {
        onSent()
        close()
      }}
      onCancel={() => {
        onDraft(emptyForm())
        close()
      }}
    />
  )
}
