/**
 * "New claim" among Home's quick actions (PLAN-V35 T2-4): a quiet outline that opens My claims
 * with the form open. It is in the first visit, so it holds a link and nothing else.
 */
import { Plus } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { NEW_CLAIM_HREF } from './paths'
import { NEW_CLAIM } from './words'

export function NewClaimAction() {
  return (
    <Button asChild variant="outline" className="touch:h-11">
      <Link to={NEW_CLAIM_HREF}>
        <Plus aria-hidden="true" />
        {NEW_CLAIM}
      </Link>
    </Button>
  )
}
