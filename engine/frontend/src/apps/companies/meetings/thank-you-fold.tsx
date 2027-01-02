/**
 * "Thank-you email", on a held meeting's row (PLAN-V41 T3-4, choice 36): the draft that waits once I
 * sent its notes. Closed, it is one quiet fold, and nothing is asked. Only on my own meetings with a
 * draft (`MeetingItem.thank_you`).
 *
 * The top bar's "Running" sign opens it with this page's address and the client in the search: the
 * newest meeting's fold then opens by itself (`asked`, from `params.ts`), comes into view and takes
 * the focus, as a deal's suggested email does.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { useThankYou } from '@/api/hooks/thank-you'
import type { MeetingItem } from '@/api/types'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { RowFold } from './row-fold'
import { ThankYouDraft } from './thank-you'
import { LOAD_FAILED, LOADING, NONE_NOW, THANK_YOU } from './thank-you-words'

export function ThankYouOnRow({ item, asked }: { item: MeetingItem; asked: string | null }) {
  const nameId = useId()
  const [open, setOpen] = useState(asked !== null)
  const [seen, setSeen] = useState(asked)
  if (asked !== seen) {
    setSeen(asked)
    if (asked !== null) setOpen(true)
  }
  const read = useThankYou({ meetingId: item.meeting.id }, { enabled: open })
  const part = useRef<HTMLElement>(null)
  const landed = useRef<string | null>(null)
  const here = open && read.data !== undefined
  useEffect(() => {
    if (!here || asked === null || asked === landed.current) return
    landed.current = asked // once: not again when the fold is closed and opened by hand
    part.current?.scrollIntoView({ block: 'nearest' })
    part.current?.focus({ preventScroll: true })
  }, [here, asked])
  return (
    <RowFold
      id={nameId}
      name={THANK_YOU}
      companyName={item.company_name}
      open={open}
      onOpenChange={setOpen}
    >
      <section
        ref={part}
        aria-labelledby={nameId}
        tabIndex={-1}
        // Room for the top bar and the fold's own button, and for the phone's Menu button.
        className="max-w-prose scroll-mt-28 scroll-mb-24 pt-2 pb-1 outline-none"
      >
        {read.data ? (
          read.data.state === 'none' ? (
            <p className="text-ui text-muted-foreground">{NONE_NOW}</p>
          ) : (
            <ThankYouDraft out={read.data} companyName={item.company_name} />
          )
        ) : read.error ? (
          <ErrorState
            error={read.error}
            context={LOAD_FAILED}
            onRetry={() => void read.refetch()}
          />
        ) : (
          <Pending label={LOADING}>
            <SkeletonLines count={6} />
          </Pending>
        )}
      </section>
    </RowFold>
  )
}
