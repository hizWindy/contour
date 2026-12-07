/**
 * A receipt before it is sent (PLAN-V35 T2-3, choice 12): its kind from its first bytes, a big
 * photo made smaller, its size against the server's limit, and only the receipt's own route ever
 * made a link.
 */
import { describe, expect, it } from 'vitest'
import { fakePhoto, jpegFile, pdfFile, pngFile } from '../fixtures'
import {
  kindOf,
  LONG_SIDE_MAX,
  overSizeWords,
  PHOTO_BYTES,
  previewOf,
  readyReceipt,
  receiptHref,
  shrinkPhoto,
  sizeWords,
  type ShrinkTools,
} from './receipt'

const MAX = 2 * 1024 * 1024

/** Canvas tools for a test: a picture of this size, and an encoder that answers these sizes. */
function tools(
  width: number,
  height: number,
  sizes: (number | null)[],
): ShrinkTools & {
  asked: { width: number; height: number; quality: number }[]
} {
  const asked: { width: number; height: number; quality: number }[] = []
  let turn = 0
  return {
    asked,
    decode: () => Promise.resolve({ width, height, source: null }),
    encode: (_picture, w, h, quality) => {
      asked.push({ width: w, height: h, quality })
      const size = sizes[Math.min(turn, sizes.length - 1)] ?? null
      turn += 1
      return Promise.resolve(size === null ? null : new Blob([new Uint8Array(size)]))
    },
  }
}

describe('kindOf', () => {
  it('reads a JPEG, a PNG and a PDF from their first bytes, whatever the file says it is', async () => {
    expect(await kindOf(jpegFile())).toBe('image/jpeg')
    expect(await kindOf(pngFile())).toBe('image/png')
    expect(await kindOf(pdfFile())).toBe('application/pdf')
    // A JPEG named as a PDF is still a JPEG.
    expect(await kindOf(new File([await jpegFile().arrayBuffer()], 'x.pdf'))).toBe('image/jpeg')
  })

  it('refuses a file that only says it is a picture', async () => {
    expect(await kindOf(fakePhoto())).toBeNull()
    expect(await kindOf(new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }))).toBeNull()
    expect(await kindOf(new File([], 'empty.jpg'))).toBeNull()
  })
})

describe('shrinkPhoto', () => {
  it('leaves a small photo as it is, with nothing encoded', async () => {
    const small = jpegFile('small.jpg', 100_000)
    const canvas = tools(1200, 900, [50_000])
    expect(await shrinkPhoto(small, canvas)).toBe(small)
    expect(canvas.asked).toEqual([])
  })

  it('makes a big photo at most 1,600 px on its long side, as a JPEG', async () => {
    const big = pngFile('IMG_0042.PNG', 1_800_000)
    const canvas = tools(4000, 3000, [250_000])
    const made = await shrinkPhoto(big, canvas)
    expect(made).not.toBe(big)
    expect(made.name).toBe('IMG_0042.jpg')
    expect(made.type).toBe('image/jpeg')
    expect(made.size).toBe(250_000)
    expect(canvas.asked[0]).toMatchObject({ width: LONG_SIDE_MAX, height: 1200 })
  })

  it('tries a lower quality while the photo is still over about 300 KB, and keeps the smallest', async () => {
    const big = jpegFile('wide.jpg', 1_500_000)
    const canvas = tools(3000, 1000, [900_000, 500_000, 320_000])
    const made = await shrinkPhoto(big, canvas)
    expect(canvas.asked.map((one) => one.quality)).toEqual([0.8, 0.65, 0.5])
    expect(made.size).toBe(320_000)
    expect(made.size).toBeGreaterThan(PHOTO_BYTES)
  })

  it('keeps the photo as it was when shrinking fails or makes it bigger', async () => {
    const photo = jpegFile('odd.jpg', 400_000)
    expect(await shrinkPhoto(photo, tools(2000, 2000, [450_000]))).toBe(photo)
    expect(await shrinkPhoto(photo, tools(2000, 2000, [null]))).toBe(photo)
    expect(await shrinkPhoto(photo, null)).toBe(photo)
    const broken: ShrinkTools = {
      decode: () => Promise.reject(new Error('unreadable')),
      encode: () => Promise.resolve(null),
    }
    expect(await shrinkPhoto(photo, broken)).toBe(photo)
  })
})

describe('readyReceipt', () => {
  it('takes a small photo and a PDF as they are', async () => {
    const photo = jpegFile()
    expect(await readyReceipt(photo, MAX, null)).toEqual({
      ok: true,
      file: photo,
      kind: 'image/jpeg',
      shrunk: false,
    })
    const pdf = pdfFile()
    expect(await readyReceipt(pdf, MAX, null)).toEqual({
      ok: true,
      file: pdf,
      kind: 'application/pdf',
      shrunk: false,
    })
  })

  it('shrinks a photo over the limit, and takes it once it fits', async () => {
    const big = jpegFile('big.jpg', 3 * 1024 * 1024)
    const ready = await readyReceipt(big, MAX, tools(4000, 3000, [280_000]))
    expect(ready).toMatchObject({ ok: true, kind: 'image/jpeg', shrunk: true })
    expect(ready.ok && ready.file.size).toBe(280_000)
  })

  it('refuses a file too big, with its size, before anything is sent', async () => {
    // A photo the browser can't shrink, and a PDF, which is never shrunk.
    expect(await readyReceipt(jpegFile('big.jpg', MAX + 1), MAX, null)).toEqual({
      ok: false,
      why: 'size',
      size: MAX + 1,
    })
    expect(await readyReceipt(pdfFile('scan.pdf', MAX + 10), MAX, null)).toEqual({
      ok: false,
      why: 'size',
      size: MAX + 10,
    })
    // Exactly the limit fits.
    expect((await readyReceipt(pdfFile('scan.pdf', MAX), MAX, null)).ok).toBe(true)
  })

  it('refuses the wrong kind and an empty file', async () => {
    expect(await readyReceipt(fakePhoto(), MAX, null)).toEqual({ ok: false, why: 'kind' })
    expect(await readyReceipt(new File([], 'nothing.pdf'), MAX, null)).toEqual({
      ok: false,
      why: 'empty',
    })
  })
})

describe('a receipt on screen', () => {
  it('says a size in plain words', () => {
    expect(sizeWords(512)).toBe('512 bytes')
    expect(sizeWords(284 * 1024)).toBe('284 KB')
    expect(sizeWords(2 * 1024 * 1024)).toBe('2 MB')
    expect(sizeWords(1.44 * 1024 * 1024)).toBe('1.4 MB')
  })

  it('never says a file over the most is the same size as the most', () => {
    const most = 2 * 1024 * 1024
    expect(overSizeWords(most + 1, most)).toBe('more than 2 MB')
    expect(overSizeWords(2.04 * 1024 * 1024, most)).toBe('more than 2 MB')
    expect(overSizeWords(2.06 * 1024 * 1024, most)).toBe('2.1 MB')
    expect(overSizeWords(3 * 1024 * 1024, most)).toBe('3 MB')
  })

  it('previews a picture as a data address, which the page’s content policy allows', async () => {
    const src = await previewOf(jpegFile())
    expect(src).toMatch(/^data:image\/jpeg;base64,/)
    // Anything else is never drawn.
    expect(await previewOf(new Blob(['<svg/>'], { type: 'image/svg+xml' }))).toBeNull()
  })

  it('makes a link only of the receipt’s own route on this site', () => {
    const own = '/api/v1/finance/claims/aaaaaaaa-0000-4000-8000-000000000001/receipt'
    expect(receiptHref(own)).toBe(own)
    for (const other of [
      'https://example.test/api/v1/finance/claims/aaaaaaaa-0000-4000-8000-000000000001/receipt',
      '//example.test/receipt',
      'javascript:alert(1)',
      `${own}?next=//example.test`,
      `${own}/../../../auth/me`,
      '/api/v1/finance/claims/not-an-id/receipt',
      '',
      null,
      undefined,
    ]) {
      expect(receiptHref(other)).toBeNull()
    }
  })
})
