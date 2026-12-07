/**
 * The lines of Home's Finance card (PLAN-V35 T2-4), loaded late:
 *
 * - **For an approver, first:** "4 claims wait for an approver", a link to the list of Sent claims.
 *   The number is the server's `to_approve`: the Sent claims without the approver's own, since
 *   nobody decides their own claim. Today's "claims to approve" is the same count. It draws
 *   nothing with none. It checks the tick itself, since the card shows to everyone signed in.
 * - **My newest claims,** three at most, each a link to its claim, with its step and its amount.
 *   It asks for My claims' own first page (the same request), so the page opens with its list.
 * - Where sign-in is off, "Claims need an account", and nothing is asked of the server.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import { useApproverClaims, useMyClaims } from '@/api/hooks/finance'
import { useCan } from '@/auth/can'
import { Money } from '@/components/money'
import { Pending } from '@/components/skeletons'
import { HOME_SHOWN, HomeLinesRoom } from './home-card'
import { FIRST_PAGE, WAITING_QUERY } from './home-query'
import { myClaimHref, TO_APPROVE_HREF } from './paths'
import {
  HOME_FAILED,
  HOME_LOADING,
  HOME_NEWEST,
  HOME_NONE,
  NO_ACCOUNT_TITLE,
  waitingForApprover,
} from './words'

/** "4 claims wait for an approver", for a person with the tick. Nothing with none. */
function ToApprove() {
  const waiting = useApproverClaims(WAITING_QUERY)
  const count = waiting.data?.to_approve ?? 0
  if (count === 0) return null
  return (
    <Link
      to={TO_APPROVE_HREF}
      data-slot="home-claims-to-approve"
      className="-mx-2 flex min-h-10 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-ui font-semibold text-foreground transition-colors duration-150 hover:bg-muted touch:min-h-12"
    >
      {waitingForApprover(count)}
      <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  )
}

function Newest() {
  const claims = useMyClaims(FIRST_PAGE)
  if (claims.isPending) {
    return (
      <Pending label={HOME_LOADING}>
        <HomeLinesRoom />
      </Pending>
    )
  }
  if (claims.isError) return <p className="text-ui text-muted-foreground">{HOME_FAILED}</p>
  const rows = claims.data.items.slice(0, HOME_SHOWN)
  if (rows.length === 0) {
    return <p className="font-serif text-ui text-muted-foreground">{HOME_NONE}</p>
  }
  return (
    <section aria-labelledby="home-finance-newest" className="flex flex-col gap-1.5">
      <h3 id="home-finance-newest" className="text-caption text-muted-foreground">
        {HOME_NEWEST}
      </h3>
      <ul className="-mx-2 flex flex-col">
        {rows.map((claim) => (
          <li key={claim.id}>
            <Link
              to={myClaimHref(claim.id)}
              className="flex min-h-10 items-baseline gap-2 rounded-md px-2 py-1.5 text-ui transition-colors duration-150 hover:bg-muted touch:min-h-12"
            >
              <span className="min-w-0 flex-1 truncate font-semibold text-foreground">
                {claim.what_for}
              </span>
              <span className="shrink-0 text-caption text-muted-foreground">
                {claim.status_word} · <Money value={claim.amount} currency="AUD" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function FinanceHomeLines() {
  const signIn = useMe().data
  const approver = useCan('finance.approve')
  if (signIn?.state !== 'signed_in') {
    return <p className="text-ui text-muted-foreground">{NO_ACCOUNT_TITLE}.</p>
  }
  return (
    <>
      {approver ? <ToApprove /> : null}
      <Newest />
    </>
  )
}
