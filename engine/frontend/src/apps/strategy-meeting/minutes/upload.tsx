/**
 * Upload a transcript (PLAN-V38 choice 28, the prototype's three steps), so AI adds what the live
 * notes missed.
 *
 *   1. Pick the meeting, where the transcript is from (each place with how to get its file), and
 *      give the file or paste the text. A .vtt, .srt, .txt or .docx file of 1 MB at most; "For a
 *      PDF, paste its text." A file it can't read is refused here, in the server's own words,
 *      before it is sent; the server's refusals show here too.
 *   2. "Read it with AI": the app's AI-working piece, and "About a minute for an hour of talk."
 *      No step trail: the server sends no stage, and a trail never runs on a timer.
 *   3. "What AI found": what the live notes missed and AI's recommendations, each with Add to the
 *      minutes (with Undo) and Not now.
 *
 * The transcript is read once and isn't kept: only what AI found is saved (choice 28, in place of
 * the prototype's "The transcript stays with this meeting."). The read belongs to the page, so
 * closing this box doesn't stop it: the page's card shows AI at work until it ends.
 */
import { X } from 'lucide-react'
import { useId, useRef, useState, type DragEvent, type RefObject } from 'react'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { AiWorking } from '@/components/ai-working/ai-working'
import { ChipGroup } from '@/components/motion/chip-group'
import { Button } from '@/components/ui/button'
import {
  Dialog,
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
import { Textarea } from '@/components/ui/textarea'
import { melbourneDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { dayWords } from '../kit/words'
import { FindingList } from './findings'
import { KINDS_READ, refusalOf } from './transcript-file'
import { useOpener } from './use-opener'
import {
  useMinutes,
  type MeetingListItem,
  type TranscriptUpload,
  type useUploadTranscript,
} from './queries'
import {
  CANCEL,
  cameUpWords,
  CHOOSE_FILE,
  DONE,
  DROP_HERE,
  foundWords,
  HIDE_PASTE,
  KINDS,
  MISSED,
  NOT_KEPT,
  OPEN_MEETINGS_ONLY,
  PASTE_EXAMPLE,
  PASTE_INSTEAD,
  PASTE_LABEL,
  PDF_LINE,
  READ_IT,
  READ_TIME,
  READING_TITLE,
  REMOVE,
  sizeWords,
  SOURCE_HOW,
  SOURCE_NAMES,
  stepWords,
  AI_RECOMMENDS,
  TRY_AGAIN,
  UPLOAD,
  WHAT_AI_FOUND,
  WHERE_FROM,
  WHICH_MEETING,
} from './words'

type Source = TranscriptUpload['source']
const SOURCES = Object.keys(SOURCE_NAMES) as Source[]

/** A refusal the person can fix in step 1: the server said no to what was given. */
function refused(status: number): boolean {
  return [403, 404, 409, 413, 422].includes(status)
}

export interface UploadDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The meetings, latest first: the ended ones can take a transcript. */
  meetings: readonly MeetingListItem[]
  /** The meeting the page shows, picked first. */
  meetingId: string
  upload: ReturnType<typeof useUploadTranscript>
  /** Where the focus goes on close when the button that opened it is gone: the header's Upload. */
  focusBack?: RefObject<HTMLElement | null>
}

export function UploadDialog({
  open,
  onOpenChange,
  meetings,
  meetingId,
  upload,
  focusBack,
}: UploadDialogProps) {
  const giveBack = useOpener(open, focusBack)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-xl"
        onCloseAutoFocus={giveBack}
      >
        {/* Drawn only while open, so each opening starts a fresh box. */}
        <UploadSteps
          meetings={meetings}
          meetingId={meetingId}
          upload={upload}
          onClose={() => {
            onOpenChange(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function UploadSteps({
  meetings,
  meetingId,
  upload,
  onClose,
}: Omit<UploadDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const ended = meetings.filter((meeting) => meeting.state === 'ended')
  const [picked, setPicked] = useState(upload.isPending ? upload.variables.meetingId : meetingId)
  const [source, setSource] = useState<Source>('teams')
  const [file, setFile] = useState<File | null>(null)
  const [pasting, setPasting] = useState(false)
  const [text, setText] = useState('')
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  const meetingIdField = useId()
  const sourceLegend = useId()
  const pasteId = useId()
  const problemId = useId()
  const input = useRef<HTMLInputElement>(null)
  const today = melbourneDate()

  const serverRefused = upload.isError && refused(upload.error.status)
  const step = upload.isIdle || serverRefused ? 1 : upload.isSuccess ? 3 : 2
  const problem =
    fileProblem ?? (serverRefused ? (upload.error.detail ?? upload.error.title) : null)
  const hasInput = file !== null || text.trim() !== ''
  const canRead = hasInput && ended.some((meeting) => meeting.id === picked) && !upload.isPending

  const read = (): void => {
    if (!canRead) return
    upload.mutate({ meetingId: picked, source, file, text: file ? '' : text })
  }

  const choose = (chosen: File | null | undefined): void => {
    if (!chosen) return
    const why = refusalOf(chosen)
    setFileProblem(why)
    if (upload.isError) upload.reset()
    if (why) {
      setFile(null)
      return
    }
    setFile(chosen)
    setPasting(false)
    setText('')
  }

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    choose(event.dataTransfer.files[0])
  }

  return (
    <>
      <DialogHeader>
        <DialogDescription>{stepWords(step)}</DialogDescription>
        {/* While AI reads, its piece's own line is the heading people see. */}
        <DialogTitle className={cn('text-balance', step === 2 && 'sr-only')}>
          {step === 1 ? UPLOAD : step === 2 ? READING_TITLE : WHAT_AI_FOUND}
        </DialogTitle>
      </DialogHeader>
      <div className="-mx-6 flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pb-1">
        {step === 1 ? (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={meetingIdField}>{WHICH_MEETING}</Label>
              <Select value={picked} onValueChange={setPicked}>
                <SelectTrigger id={meetingIdField} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ended.map((meeting) => (
                    <SelectItem key={meeting.id} value={meeting.id}>
                      {dayWords(meeting.meeting_on, today)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {ended.length === 0 ? (
                <p className="text-caption text-muted-foreground">{OPEN_MEETINGS_ONLY}</p>
              ) : null}
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend id={sourceLegend} className="pb-2 text-ui font-semibold text-foreground">
                {WHERE_FROM}
              </legend>
              <ChipGroup
                mode="one"
                aria-labelledby={sourceLegend}
                options={SOURCES.map((value) => ({ value, label: SOURCE_NAMES[value] }))}
                value={[source]}
                onChange={(value) => {
                  const next = value[0]
                  if (next) setSource(next)
                }}
              />
              <p className="text-caption text-pretty text-muted-foreground">{SOURCE_HOW[source]}</p>
            </fieldset>

            <div className="flex flex-col gap-3">
              {file ? (
                <div
                  data-slot="transcript-file"
                  className="flex items-center gap-3 rounded-lg border bg-background px-3 py-2"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-ui font-semibold text-foreground">
                      {file.name}
                    </span>
                    <span className="text-caption text-muted-foreground">
                      {sizeWords(file.size)}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`${REMOVE} ${file.name}`}
                    onClick={() => {
                      setFile(null)
                      upload.reset()
                    }}
                  >
                    <X aria-hidden="true" />
                    {REMOVE}
                  </Button>
                </div>
              ) : (
                <div
                  data-slot="transcript-drop"
                  onDragOver={(event) => {
                    event.preventDefault()
                  }}
                  onDrop={onDrop}
                  className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-input bg-background px-4 py-6 text-center"
                >
                  <span className="text-ui font-semibold text-foreground">{DROP_HERE}</span>
                  <span className="text-caption text-pretty text-muted-foreground">
                    {KINDS} {PDF_LINE}
                  </span>
                  {/* The button below is the control: this input only opens the file chooser. */}
                  <input
                    ref={input}
                    type="file"
                    accept={KINDS_READ.join(',')}
                    tabIndex={-1}
                    aria-hidden="true"
                    aria-label={CHOOSE_FILE}
                    className="sr-only"
                    onChange={(event) => {
                      choose(event.target.files?.[0])
                      event.target.value = ''
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-1"
                    aria-describedby={problem ? problemId : undefined}
                    onClick={() => {
                      input.current?.click()
                    }}
                  >
                    {CHOOSE_FILE}
                  </Button>
                </div>
              )}
              {problem ? (
                <p
                  id={problemId}
                  role="alert"
                  className="text-caption text-pretty text-destructive-ink"
                >
                  {problem}
                </p>
              ) : null}
              {file ? null : (
                <Button
                  type="button"
                  variant="link"
                  className="self-start px-0"
                  aria-expanded={pasting}
                  aria-controls={pasting ? pasteId : undefined}
                  onClick={() => {
                    setPasting(!pasting)
                  }}
                >
                  {pasting ? HIDE_PASTE : PASTE_INSTEAD}
                </Button>
              )}
              {pasting && !file ? (
                <div id={pasteId} className="flex flex-col gap-1.5">
                  <Label htmlFor={`${pasteId}-text`}>{PASTE_LABEL}</Label>
                  <Textarea
                    id={`${pasteId}-text`}
                    value={text}
                    rows={6}
                    placeholder={PASTE_EXAMPLE}
                    className="max-h-[40vh]"
                    onChange={(event) => {
                      setText(event.target.value)
                      setFileProblem(null)
                      if (upload.isError) upload.reset()
                    }}
                  />
                </div>
              ) : null}
            </div>
          </>
        ) : step === 2 ? (
          <div className="flex flex-col gap-2">
            <AiWorking
              state={upload.isError ? 'failed' : 'working'}
              verb="Reading"
              subject="the transcript"
              reason={upload.isError ? (upload.error.detail ?? upload.error.title) : null}
              retry={
                <Button type="button" variant="outline" size="sm" onClick={read}>
                  {TRY_AGAIN}
                </Button>
              }
            />
            {upload.isError ? null : (
              <p className="text-caption text-muted-foreground">{READ_TIME}</p>
            )}
          </div>
        ) : (
          <Found meetingId={picked} />
        )}
      </div>

      <DialogFooter className="sm:items-center">
        {step === 1 ? (
          <>
            <p className="text-caption text-pretty text-muted-foreground sm:mr-auto">{NOT_KEPT}</p>
            <Button type="button" variant="outline" onClick={onClose}>
              {CANCEL}
            </Button>
            <Button type="button" disabled={!canRead} onClick={read}>
              {READ_IT}
            </Button>
          </>
        ) : step === 2 ? (
          <Button type="button" variant="outline" onClick={onClose}>
            {upload.isError ? CANCEL : DONE}
          </Button>
        ) : (
          <FoundFoot meetingId={picked} onDone={onClose} />
        )}
      </DialogFooter>
    </>
  )
}

/** Step 3: what AI found, from the minutes as the read left them (and each Add after). */
function Found({ meetingId }: { meetingId: string }) {
  const minutes = useMinutes(meetingId).data
  if (!minutes) return null
  const missed = minutes.findings.filter((finding) => finding.kind === 'missed')
  const recommends = minutes.findings.filter((finding) => finding.kind === 'recommend')
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-ui text-pretty text-foreground">
          {foundWords(missed.length, recommends.length)}
        </p>
        {/* AI wrote each point: each one is checked as it is added. */}
        {minutes.findings.length > 0 ? <AiMadeMark use /> : null}
      </div>
      {missed.length > 0 ? (
        <section className="flex flex-col gap-1">
          <h3 className="text-body font-semibold text-balance text-foreground">{MISSED}</h3>
          <FindingList findings={missed} minutes={minutes} canSend={minutes.can_send} />
        </section>
      ) : null}
      {recommends.length > 0 ? (
        <section className={cn('flex flex-col gap-1', missed.length > 0 && 'border-t pt-3')}>
          <h3 className="text-body font-semibold text-balance text-foreground">{AI_RECOMMENDS}</h3>
          <FindingList findings={recommends} minutes={minutes} canSend={minutes.can_send} />
        </section>
      ) : null}
    </div>
  )
}

function FoundFoot({ meetingId, onDone }: { meetingId: string; onDone: () => void }) {
  const minutes = useMinutes(meetingId).data
  return (
    <>
      {minutes ? (
        <p className="text-caption text-pretty text-muted-foreground sm:mr-auto">
          {cameUpWords(minutes.discussed, minutes.projects)}
        </p>
      ) : null}
      <Button type="button" onClick={onDone}>
        {DONE}
      </Button>
    </>
  )
}
