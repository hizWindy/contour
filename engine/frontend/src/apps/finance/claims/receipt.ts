/**
 * A receipt before it is sent (PLAN-V35 T2-3, choice 8): what kind of file it is, a big photo
 * made smaller, and its size checked, so a file the server would refuse never leaves the phone.
 *
 * - **The kind is read from the file's first bytes,** as the server reads it (a JPEG, a PNG or a
 *   PDF), never from its name or what the phone calls it.
 * - **A photo is made smaller in the browser:** at most 1,600 px on its long side and about 300 KB,
 *   as a JPEG, on a canvas. No package. A photo already that small goes as it is, and so does a
 *   PDF. Where the browser can't do it (or it fails), the file goes as it is.
 * - **Then the size:** a file over the server's limit (2 MB) is refused here in plain words. The
 *   server still checks, and its own refusal shows as it is.
 * - **The preview is a `data:` address,** which the page's content policy allows for pictures. A
 *   `blob:` address is not allowed there.
 *
 * The canvas work goes through `ShrinkTools`, so a test can stand in for the browser's.
 */

export type ReceiptKind = 'image/jpeg' | 'image/png' | 'application/pdf'

/** A photo's long side after shrinking, in pixels (choice 8). */
export const LONG_SIDE_MAX = 1600
/** About how big a shrunk photo may be, in bytes (choice 8: about 300 KB). */
export const PHOTO_BYTES = 300 * 1024
/** The JPEG qualities tried in turn, until the photo fits. */
const QUALITIES = [0.8, 0.65, 0.5] as const

const HEAD_BYTES = 8

/** A blob's bytes, read the way every browser (and the test page) can. */
function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      resolve(
        reader.result instanceof ArrayBuffer ? new Uint8Array(reader.result) : new Uint8Array(),
      )
    }
    reader.onerror = () => {
      reject(new Error('unreadable'))
    }
    reader.readAsArrayBuffer(blob)
  })
}

function startsWith(bytes: Uint8Array, head: readonly number[]): boolean {
  return head.every((byte, index) => bytes[index] === byte)
}

/** What the file is, from its first bytes. Null: not a JPEG, a PNG or a PDF. */
export async function kindOf(file: Blob): Promise<ReceiptKind | null> {
  let head: Uint8Array
  try {
    head = await bytesOf(file.slice(0, HEAD_BYTES))
  } catch {
    return null
  }
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf' // "%PDF-"
  return null
}

/** A decoded photo: its size, and what the canvas draws. */
export interface Picture {
  width: number
  height: number
  source: unknown
}

/** The browser's part of shrinking: read a photo, and write it as a JPEG at a size and quality. */
export interface ShrinkTools {
  decode: (file: Blob) => Promise<Picture>
  encode: (picture: Picture, width: number, height: number, quality: number) => Promise<Blob | null>
}

/** The browser's own tools, or null where it has none (an old browser, a test page). */
export function browserTools(): ShrinkTools | null {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  return {
    decode: async (file) => {
      const bitmap = await createImageBitmap(file)
      return { width: bitmap.width, height: bitmap.height, source: bitmap }
    },
    encode: (picture, width, height, quality) =>
      new Promise((resolve) => {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) {
          resolve(null)
          return
        }
        // A see-through PNG would turn black as a JPEG: white paper behind it.
        context.fillStyle = 'white'
        context.fillRect(0, 0, width, height)
        context.drawImage(picture.source as CanvasImageSource, 0, 0, width, height)
        canvas.toBlob(resolve, 'image/jpeg', quality)
      }),
  }
}

/** "receipt.PNG" gives "receipt.jpg". */
function jpegName(name: string): string {
  const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, '')
  return `${base || 'receipt'}.jpg`
}

/**
 * A photo made smaller, as a JPEG: at most 1,600 px on its long side and about 300 KB. It gives
 * the file back as it is when it is small already, when the browser can't shrink it, or when the
 * shrunk one would be bigger.
 */
export async function shrinkPhoto(
  file: File,
  tools: ShrinkTools | null = browserTools(),
): Promise<File> {
  if (tools === null) return file
  try {
    const picture = await tools.decode(file)
    const long = Math.max(picture.width, picture.height)
    if (long <= 0) return file
    if (long <= LONG_SIDE_MAX && file.size <= PHOTO_BYTES) return file
    const scale = Math.min(1, LONG_SIDE_MAX / long)
    const width = Math.max(1, Math.round(picture.width * scale))
    const height = Math.max(1, Math.round(picture.height * scale))
    let best: Blob | null = null
    for (const quality of QUALITIES) {
      const made = await tools.encode(picture, width, height, quality)
      if (made === null || made.size === 0) continue
      if (best === null || made.size < best.size) best = made
      if (made.size <= PHOTO_BYTES) break
    }
    if (best === null || best.size >= file.size) return file
    return new File([best], jpegName(file.name), { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export type ReadyReceipt =
  | { ok: true; file: File; kind: ReceiptKind; shrunk: boolean }
  | { ok: false; why: 'kind' | 'empty' }
  | { ok: false; why: 'size'; size: number }

/**
 * A picked file, made ready to send: its kind read, a photo shrunk, its size checked against the
 * server's limit. `ok: false` says why it can't be a receipt, before anything is sent.
 */
export async function readyReceipt(
  picked: File,
  maxBytes: number,
  tools: ShrinkTools | null = browserTools(),
): Promise<ReadyReceipt> {
  if (picked.size === 0) return { ok: false, why: 'empty' }
  const kind = await kindOf(picked)
  if (kind === null) return { ok: false, why: 'kind' }
  if (kind === 'application/pdf') {
    if (picked.size > maxBytes) return { ok: false, why: 'size', size: picked.size }
    return { ok: true, file: picked, kind, shrunk: false }
  }
  const file = await shrinkPhoto(picked, tools)
  if (file.size > maxBytes) return { ok: false, why: 'size', size: file.size }
  const shrunk = file !== picked
  return { ok: true, file, kind: shrunk ? 'image/jpeg' : kind, shrunk }
}

/** "284 KB", "1.4 MB", "2 MB". */
export function sizeWords(bytes: number): string {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes)).toString()} bytes`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024).toString()} KB`
  const tenths = Math.round((bytes / (1024 * 1024)) * 10) / 10
  return `${Number.isInteger(tenths) ? tenths.toString() : tenths.toFixed(1)} MB`
}

/**
 * The size of a file that is over the most: "3 MB", "2.4 MB", or "more than 2 MB" for one so
 * little over that its rounded size reads the same as the most (2.04 MB against 2 MB), so the
 * sentence never says "is 2 MB" beside "2 MB at most".
 */
export function overSizeWords(bytes: number, maxBytes: number): string {
  const size = sizeWords(bytes)
  const most = sizeWords(maxBytes)
  return size === most ? `more than ${most}` : size
}

/** A picture's `data:` address for its preview, or null when it can't be read. */
export function previewOf(file: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : ''
      resolve(/^data:image\/(?:jpeg|png);base64,/.test(text) ? text : null)
    }
    reader.onerror = () => {
      resolve(null)
    }
    reader.readAsDataURL(file)
  })
}

const RECEIPT_PATH =
  /^\/api\/v1\/finance\/claims\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/receipt$/i

/**
 * The address of a claim's receipt, only when it is the receipt's own route on this site. The
 * server sends it (`ReceiptOut.url`); anything else there is never made a link or a picture.
 */
export function receiptHref(url: string | null | undefined): string | null {
  return typeof url === 'string' && RECEIPT_PATH.test(url) ? url : null
}

/** A receipt ready to send. */
export interface PickedReceipt {
  file: File
  kind: ReceiptKind
  /** The photo was made smaller. */
  shrunk: boolean
}
