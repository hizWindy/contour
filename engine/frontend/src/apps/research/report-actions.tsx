/**
 * The Research report's buttons, at the right of its header (PLAN-V32 T3-4, choice 24). One Navy
 * button at most.
 *
 * - **Open call prep** (Navy): the company's page with call prep open, as the shared next step's
 *   "Call now" builds it (`placeOf`), so it shows only to people who may open both: the Companies
 *   and call prep ticks, and not a Viewer. A HubSpot company opens by its id; one not in HubSpot
 *   opens as a found company (`lead:<id>`), which the Companies page lists only for a good lead
 *   (Pass or Director review) and opens only for a person who may see the Lead Finder, so a Watch
 *   or a Drop not in HubSpot, or a person without the Lead Finder, has none (TBC at the look).
 * - **Add to HubSpot** (outline): only for a company not in HubSpot yet (the row's `hubspot_id`),
 *   and only for people who may send leads. It opens the lead card's own preview
 *   (`SendToHubSpotDialog`) for the report's lead. While HubSpot writing is off, the preview still
 *   works and the dialog says why nothing can be sent.
 * - **Research again:** quiet while the report is fresh, as call prep is the next step then; the
 *   Navy one when the report is older or the research failed, as before (then Open call prep is an
 *   outline). It fills the Research box in with the company, which asks first, with the cost.
 */
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useMe, usePreviewLeadHubSpot, useSendLeadHubSpot } from '@/api/hooks'
import type { ReportOut } from '@/api/types'
import { ADD_TO_HUBSPOT, ADDED_WORDS } from '@/apps/assistant/card/research-words'
import { canSeeModule, useCanWrite } from '@/auth/can'
import { SendToHubSpotDialog } from '@/components/hubspot/send-to-hubspot-dialog'
import { NextStepButton, placeOf, useNextStepAccess } from '@/components/next-step'
import { Button } from '@/components/ui/button'
import { toastProblem } from '@/lib/problems'
import { againHref } from './params'
import { callPrepKey } from './report-brief'
import { OPEN_CALL_PREP, RESEARCH_AGAIN } from './words'

/** "Add to HubSpot": the lead card's preview, then its send, by the report's lead. */
function AddToHubSpot({ leadId, name }: { leadId: string; name: string }) {
  const [open, setOpen] = useState(false)
  const preview = usePreviewLeadHubSpot(leadId)
  const send = useSendLeadHubSpot(leadId)
  const write = send.data ?? preview.data ?? undefined
  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setOpen(true)
          if (!send.data) preview.mutate(undefined)
        }}
      >
        {ADD_TO_HUBSPOT}
      </Button>
      <SendToHubSpotDialog
        open={open}
        onOpenChange={setOpen}
        company={name}
        write={write}
        loading={preview.isPending}
        error={preview.error}
        sending={send.isPending}
        onConfirm={() => {
          if (!write) return
          send.mutate(write.id, {
            onSuccess: (result) => {
              const words =
                result.status in ADDED_WORDS
                  ? ADDED_WORDS[result.status as keyof typeof ADDED_WORDS]
                  : null
              if (words) toast(words)
            },
            onError: toastProblem,
          })
        }}
      />
    </>
  )
}

export function ReportActions({ row }: { row: ReportOut }) {
  const canResearch = useCanWrite('companies.research')
  const canSend = useCanWrite('lead_finder.send_to_hubspot')
  const access = useNextStepAccess()
  // A found company opens through the Lead Finder only (the server's `visible_leads`).
  const leadFinder = canSeeModule(useMe().data, 'lead_finder')
  const body = row.status === 'done' ? row.report : null
  const key = body ? callPrepKey(row, body, leadFinder) : null
  const prep = key
    ? placeOf('call_now', { companyKey: key, dealPage: null, hubspotUrl: null }, access)
    : null
  // Research again is the next step once the report is older, or failed (TBC at the look).
  const againIsMain = row.status === 'failed' || (row.status === 'done' && !row.fresh)
  const againVariant = againIsMain ? 'default' : prep ? 'ghost' : 'outline'
  const again =
    canResearch && row.status !== 'running' ? (
      <Button asChild variant={againVariant}>
        <Link to={againHref(row)}>{RESEARCH_AGAIN}</Link>
      </Button>
    ) : null
  const add =
    body && canSend && !row.hubspot_id ? (
      <AddToHubSpot leadId={body.lead_id} name={body.company || row.company} />
    ) : null
  if (!prep && !add && !again) return null
  return (
    <>
      {prep ? (
        <NextStepButton
          action={{
            key: 'call_now',
            label: OPEN_CALL_PREP,
            kind: 'call',
            href: prep.href,
            external: false,
          }}
          main={!againIsMain}
          size="default"
        />
      ) : null}
      {add}
      {again}
    </>
  )
}
