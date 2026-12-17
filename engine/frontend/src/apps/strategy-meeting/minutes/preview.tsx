/**
 * One person's email, as it would go (PLAN-V38 choice 27, the prototype's "Email preview"): its
 * subject, who it goes to (pick another person here), and its words, read from the server
 * (`GET .../emails/{person}`), so the preview is the email.
 *
 * - **Its words, not its HTML:** the email's own page loads its font from the web, which this
 *   site doesn't allow, and it is drawn light in a dark app. Its plain text holds the same words:
 *   the title, "Hi Jo,", their actions, the summary and the link's label.
 * - **It warns** when the person is unticked ("Unticked: this email won't be sent.") and when it
 *   can't go (not a Contour address).
 */
import { Info } from 'lucide-react'
import { useId } from 'react'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { emailBlocks } from './email-text'
import { useEmailPreview, type Minutes } from './queries'
import { useOpener } from './use-opener'
import { CLOSE, EMAIL_FAILED, EMAIL_PREVIEW, LOADING_EMAIL, TO, UNTICKED_EMAIL } from './words'

export interface EmailPreviewProps {
  minutes: Minutes
  /** Whose email is open, or none. */
  person: string | null
  onPerson: (person: string | null) => void
  unticked: ReadonlySet<string>
}

export function EmailPreview({ minutes, person, onPerson, unticked }: EmailPreviewProps) {
  const toId = useId()
  const preview = useEmailPreview(minutes.id, person)
  const email = minutes.outgoing.emails.find((each) => each.person.id === person)
  const off = email ? unticked.has(email.key) : false
  const giveBack = useOpener(person !== null)

  return (
    <Dialog
      open={person !== null}
      onOpenChange={(open) => {
        if (!open) onPerson(null)
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-xl"
        onCloseAutoFocus={giveBack}
      >
        <DialogHeader>
          <DialogDescription>{EMAIL_PREVIEW}</DialogDescription>
          <DialogTitle className="text-balance break-words">
            {preview.data?.subject ?? email?.person.name ?? EMAIL_PREVIEW}
          </DialogTitle>
        </DialogHeader>
        <div className="-mx-6 flex min-h-0 flex-col gap-4 overflow-y-auto px-6">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={toId}>{TO}</Label>
            <Select
              value={person ?? undefined}
              onValueChange={(value) => {
                onPerson(value)
              }}
            >
              <SelectTrigger id={toId} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {minutes.outgoing.emails.map((each) => (
                  <SelectItem key={each.person.id} value={each.person.id}>
                    {each.person.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {off ? <Warning>{UNTICKED_EMAIL}</Warning> : null}
          {preview.data?.problem ? <Warning>{preview.data.problem}</Warning> : null}
          {preview.isPending ? (
            <Pending label={LOADING_EMAIL}>
              <SkeletonLines count={6} />
            </Pending>
          ) : preview.isError ? (
            <ErrorState
              error={preview.error}
              context={EMAIL_FAILED}
              onRetry={() => {
                void preview.refetch()
              }}
            />
          ) : (
            <EmailWords text={preview.data.text} />
          )}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {CLOSE}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Warning({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-review bg-review-soft px-3 py-2 text-ui text-pretty text-review-ink">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

function EmailWords({ text }: { text: string }) {
  return (
    <article
      data-slot="email-words"
      className="flex flex-col gap-3 rounded-lg border bg-background p-4 text-ui text-foreground"
    >
      {emailBlocks(text).map((block, index) => {
        switch (block.kind) {
          case 'title':
            return (
              <p key={index} className="text-section font-semibold text-pretty">
                {block.text}
              </p>
            )
          case 'heading':
            return (
              <p key={index} className="pt-2 font-semibold">
                {block.text}
              </p>
            )
          case 'bullets':
            return (
              <ul key={index} className="flex list-disc flex-col gap-1 pl-5 text-pretty">
                {block.items.map((item, at) => (
                  <li key={at} className="break-words">
                    {item}
                  </li>
                ))}
              </ul>
            )
          case 'link':
            return (
              <p key={index} className="pt-2 text-caption font-semibold text-muted-foreground">
                {block.label}
              </p>
            )
          case 'paragraph':
            return (
              <p key={index} className="text-pretty break-words">
                {block.text}
              </p>
            )
        }
      })}
    </article>
  )
}
