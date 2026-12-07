/**
 * What Finance sends (PLAN-V35 T2-3): a claim's form, field by field, with money as text and the
 * receipt as a file; and the pay run's file name, taken from the server's header with only safe
 * letters. The form is checked by itself: a file doesn't survive a Request under jsdom (setup.ts).
 */
import { describe, expect, it, vi } from 'vitest'
import { claimForm, fetchPayRun, receiptForm, type ClaimDraft } from './finance'

const DRAFT: ClaimDraft = {
  spent_on: '2026-12-04',
  what_for: 'Taxi to the Northwind site',
  category: 'travel',
  amount: '84.50',
  gst: null,
  job_kind: 'none',
  job_id: null,
  note: '',
  file: null,
}

function fields(form: FormData): Record<string, string> {
  const out: Record<string, string> = {}
  form.forEach((value, key) => {
    out[key] = typeof value === 'string' ? value : `file:${value.name}`
  })
  return out
}

describe('claimForm', () => {
  it('sends what a claim must have, and leaves out what the server works out', () => {
    expect(fields(claimForm(DRAFT))).toEqual({
      spent_on: '2026-12-04',
      what_for: 'Taxi to the Northwind site',
      category: 'travel',
      amount: '84.50',
      job_kind: 'none',
    })
  })

  it('sends the amount as the text it was given, never a number', () => {
    const form = claimForm({ ...DRAFT, amount: '100000.00', gst: '0.00' })

    expect(form.get('amount')).toBe('100000.00')
    expect(form.get('gst')).toBe('0.00')
  })

  it('sends the job, a trimmed note and the receipt under its own name', async () => {
    const file = new File(['%PDF-1.7 sample'], 'taxi.pdf', { type: 'application/pdf' })
    const form = claimForm({
      ...DRAFT,
      job_kind: 'ops_job',
      job_id: 'bbbbbbbb-0000-4000-8000-000000000001',
      note: '  Shared with Pat Sample.  ',
      file,
    })

    expect(form.get('job_kind')).toBe('ops_job')
    expect(form.get('job_id')).toBe('bbbbbbbb-0000-4000-8000-000000000001')
    expect(form.get('note')).toBe('Shared with Pat Sample.')
    const sent = form.get('file')
    expect(sent).toBeInstanceOf(File)
    expect((sent as File).name).toBe('taxi.pdf')
    expect(await (sent as File).text()).toBe('%PDF-1.7 sample')
  })

  it('never sends a job id with "No client"', () => {
    const form = claimForm({ ...DRAFT, job_kind: 'none', job_id: 'left-over' })

    expect(form.has('job_id')).toBe(false)
  })
})

describe('receiptForm', () => {
  it('holds the file alone', () => {
    const file = new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })
    const form = receiptForm(file)

    expect([...form.keys()]).toEqual(['file'])
    expect((form.get('file') as File).name).toBe('receipt.jpg')
  })
})

describe('fetchPayRun', () => {
  function answer(disposition: string | null): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response('person,total\n', {
            headers: {
              'content-type': 'text/csv',
              ...(disposition === null ? {} : { 'content-disposition': disposition }),
            },
          }),
        ),
      ),
    )
  }

  it.each([
    ['attachment; filename="pay-run-2026-12-07.csv"', 'pay-run-2026-12-07.csv'],
    ['attachment; filename=pay-run.csv', 'pay-run.csv'],
    // Only safe letters are kept, it never starts with a dot, and it stays a CSV.
    ['attachment; filename="../../pay run<x>.csv"', 'payrunx.csv'],
    ['attachment; filename="pay-run.exe"', 'pay-run.csv'],
    [null, 'pay-run.csv'],
  ])('names the file from %s', async (disposition, name) => {
    answer(disposition)

    const file = await fetchPayRun()

    expect(file.filename).toBe(name)
    expect(await file.blob.text()).toBe('person,total\n')
  })

  it("throws the server's refusal, in its words", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json(
            { title: 'Not open to you', status: 403, code: 'forbidden', detail: 'Ask an admin.' },
            { status: 403 },
          ),
        ),
      ),
    )

    await expect(fetchPayRun()).rejects.toMatchObject({ status: 403, title: 'Not open to you' })
  })
})
