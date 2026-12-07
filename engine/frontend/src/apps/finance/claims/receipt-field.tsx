/**
 * "Add the receipt" (PLAN-V35 T2-3, choices 8 and 12): a photo from the phone's camera, or a file.
 *
 * - **Two buttons** (`ReceiptPick`). "Take a photo" opens the camera through the file input's
 *   `capture`; it shows on a touch screen only, since a laptop would open the same file box twice.
 *   The other takes a JPEG, a PNG or a PDF. A claim's panel uses the same two to swap a receipt.
 * - **Checked before it is sent** (`receipt.ts`, `useReadyReceipt`): the kind from the file's first
 *   bytes, a big photo made smaller, then the size against the server's limit. A file that can't
 *   be a receipt says why in plain words, and the last good one stays.
 * - **A preview** (`ReceiptField`): the photo itself, or a PDF's name, with its size. A new pick
 *   takes its place, and "Remove the receipt" clears it.
 * - A receipt is optional: a claim with none is sent and flagged, and the form says so.
 */
import { Camera, FileText, Paperclip, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  ADD_RECEIPT,
  CHOOSE_FILE,
  RECEIPT_ALT,
  RECEIPT_HINT,
  RECEIPT_READING,
  REMOVE_RECEIPT,
  TAKE_PHOTO,
} from '../words'
import { previewOf, sizeWords, type PickedReceipt, type ShrinkTools } from './receipt'
import { useReadyReceipt } from './use-ready-receipt'

export interface ReceiptPickProps {
  onPick: (file: File | undefined) => void
  disabled?: boolean
  /** The file button's words: "Choose a file", or "Swap the receipt" on a claim's panel. */
  chooseLabel?: string
  /** The id of the line that says what is wrong with the last pick, if any. */
  describedBy?: string
}

/** The two buttons, and the file inputs they open. */
export function ReceiptPick({
  onPick,
  disabled = false,
  chooseLabel = CHOOSE_FILE,
  describedBy,
}: ReceiptPickProps) {
  const camera = useRef<HTMLInputElement>(null)
  const chooser = useRef<HTMLInputElement>(null)
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-describedby={describedBy}
        className="hidden touch:inline-flex"
        onClick={() => camera.current?.click()}
      >
        <Camera aria-hidden="true" />
        {TAKE_PHOTO}
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-describedby={describedBy}
        onClick={() => chooser.current?.click()}
      >
        <Paperclip aria-hidden="true" />
        {chooseLabel}
      </Button>
      {/* The buttons above are the controls: the inputs only open the camera or the file box. */}
      <input
        ref={camera}
        type="file"
        hidden
        tabIndex={-1}
        data-slot="receipt-camera"
        accept="image/jpeg,image/png"
        capture="environment"
        onChange={(event) => {
          const picked = event.target.files?.[0]
          // Cleared, so the same file can be picked again.
          event.target.value = ''
          onPick(picked)
        }}
      />
      <input
        ref={chooser}
        type="file"
        hidden
        tabIndex={-1}
        data-slot="receipt-file"
        accept="image/jpeg,image/png,application/pdf"
        onChange={(event) => {
          const picked = event.target.files?.[0]
          event.target.value = ''
          onPick(picked)
        }}
      />
    </div>
  )
}

export interface ReceiptFieldProps {
  value: PickedReceipt | null
  onChange: (receipt: PickedReceipt | null) => void
  /** The biggest file the server takes, in bytes (`ClaimFormOut.file_max_bytes`). */
  maxBytes: number
  disabled?: boolean
  /** True while a pick is being read: the form waits for it before it sends. */
  onBusy?: (busy: boolean) => void
  /** The canvas tools, for a test. Left out: the browser's own. */
  tools?: ShrinkTools | null
}

export function ReceiptField({
  value,
  onChange,
  maxBytes,
  disabled = false,
  onBusy,
  tools,
}: ReceiptFieldProps) {
  const ready = useReadyReceipt(maxBytes, onChange, tools)
  const [preview, setPreview] = useState<{ of: File; src: string } | null>(null)
  const titleId = useId()
  const errorId = useId()

  const { reading } = ready
  useEffect(() => {
    onBusy?.(reading)
    // Only the reading itself is told on: a new `onBusy` each draw changes nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading])

  const file = value?.file ?? null
  const kind = value?.kind ?? null
  useEffect(() => {
    if (file === null || kind === null || kind === 'application/pdf') return
    let live = true
    // The picture's kind comes from its bytes, so the address says it even when the phone didn't.
    void previewOf(new Blob([file], { type: kind })).then((src) => {
      if (live && src !== null) setPreview({ of: file, src })
    })
    return () => {
      live = false
    }
  }, [file, kind])

  const shown = value !== null && preview?.of === value.file ? preview.src : null
  return (
    <section aria-labelledby={titleId} data-slot="receipt-field" className="flex flex-col gap-2">
      <h3 id={titleId} className="text-ui font-semibold text-foreground">
        {ADD_RECEIPT}
      </h3>
      <ReceiptPick
        onPick={ready.take}
        disabled={disabled || reading}
        describedBy={ready.error ? errorId : undefined}
      />
      {reading ? (
        <p role="status" className="text-caption text-muted-foreground">
          {RECEIPT_READING}
        </p>
      ) : null}
      {ready.error ? (
        <p id={errorId} role="alert" className="text-ui text-destructive-ink">
          {ready.error}
        </p>
      ) : null}
      {value ? (
        <div
          data-slot="receipt-preview"
          className="flex items-start gap-3 rounded-lg border bg-card p-2"
        >
          {value.kind === 'application/pdf' ? (
            <span
              aria-hidden="true"
              className="flex size-16 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground"
            >
              <FileText className="size-6" />
            </span>
          ) : shown ? (
            <img
              src={shown}
              alt={RECEIPT_ALT}
              className="size-16 shrink-0 rounded-md border object-cover"
            />
          ) : (
            <span aria-hidden="true" className="size-16 shrink-0 rounded-md bg-secondary" />
          )}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-1">
            <span className="text-ui break-all text-foreground">{value.file.name}</span>
            <span className="text-caption text-muted-foreground">
              {value.shrunk
                ? `${sizeWords(value.file.size)}, made smaller`
                : sizeWords(value.file.size)}
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label={REMOVE_RECEIPT}
            onClick={() => {
              // A pick still being read is dropped with it.
              ready.reset()
              onChange(null)
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ) : (
        <p className="text-caption text-muted-foreground">{RECEIPT_HINT}</p>
      )}
    </section>
  )
}
