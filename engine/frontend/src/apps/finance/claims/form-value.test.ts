/**
 * The claim form's rules (PLAN-V35 T2-3, choices 12 to 14): what is wrong with it, and what a
 * change sends. Money stays text.
 */
import { describe, expect, it } from 'vitest'
import { claim, FORM } from '../fixtures'
import {
  checkForm,
  clearChanged,
  emptyForm,
  formOf,
  NO_JOB,
  patchOf,
  type Errors,
  type FormValue,
} from './form-value'

const TODAY = '2026-12-07'

function filled(over: Partial<FormValue> = {}): FormValue {
  return {
    ...emptyForm(TODAY),
    whatFor: 'Taxi to the Northwind site',
    category: 'travel',
    amount: '84.5',
    ...over,
  }
}

describe('checkForm', () => {
  it('starts a new claim on today in Melbourne, with no client and nothing typed', () => {
    expect(emptyForm(TODAY)).toEqual({
      receipt: null,
      day: TODAY,
      whatFor: '',
      category: '',
      amount: '',
      noGst: false,
      job: NO_JOB,
      note: '',
    })
    expect(NO_JOB).toEqual({ kind: 'none', id: null, label: 'No client (office cost)' })
  })

  it('passes a filled form, and gives the amount as one strict text', () => {
    expect(checkForm(filled(), FORM, TODAY)).toEqual({ errors: {}, amount: '84.50' })
    // A receipt and a note are optional.
    expect(checkForm(filled({ amount: 'A$1,250' }), FORM, TODAY).amount).toBe('1250.00')
  })

  it('says what is wrong under each field, in plain words', () => {
    const { errors, amount } = checkForm(emptyForm(TODAY), FORM, TODAY)
    expect(amount).toBeNull()
    expect(errors).toEqual({
      whatFor: 'Say what it was for.',
      category: 'Pick a category.',
      amount: 'Enter the amount in dollars and cents, like 84.50.',
    })
  })

  it('refuses a day after today, an amount of nothing and one over the most a claim can be', () => {
    expect(checkForm(filled({ day: '2026-12-08' }), FORM, TODAY).errors.day).toBe(
      "The day can't be after today.",
    )
    expect(checkForm(filled({ day: TODAY }), FORM, TODAY).errors.day).toBeUndefined()
    expect(checkForm(filled({ day: '' }), FORM, TODAY).errors.day).toBe(
      'Pick the day of the spend.',
    )
    expect(checkForm(filled({ amount: '0' }), FORM, TODAY).errors.amount).toBe(
      'Enter an amount above A$0.',
    )
    expect(checkForm(filled({ amount: '100000.01' }), FORM, TODAY).errors.amount).toBe(
      'Enter A$100,000.00 or less.',
    )
    expect(checkForm(filled({ whatFor: '   ' }), FORM, TODAY).errors.whatFor).toBeDefined()
  })
})

describe('patchOf', () => {
  const mine = claim()

  it('sends nothing when nothing changed', () => {
    expect(patchOf(mine, formOf(mine), '84.50')).toEqual({})
    // The same amount written another way is the same amount.
    expect(patchOf(mine, { ...formOf(mine), amount: '84.5' }, '84.50')).toEqual({})
  })

  it('sends only the fields that changed', () => {
    const value = { ...formOf(mine), whatFor: 'Taxi home from the site', note: ' Late finish ' }
    expect(patchOf(mine, value, '84.50')).toEqual({
      what_for: 'Taxi home from the site',
      note: 'Late finish',
    })
  })

  it('sends a new amount with no GST beside it, so the server works the GST out again', () => {
    expect(patchOf(mine, { ...formOf(mine), amount: '99' }, '99.00')).toEqual({ amount: '99.00' })
  })

  it('sends 0.00 for "No GST on this receipt", and the amount again when the tick comes off', () => {
    expect(patchOf(mine, { ...formOf(mine), noGst: true }, '84.50')).toEqual({
      amount: '84.50',
      gst: '0.00',
    })
    const free = claim({ gst: '0.00' })
    expect(formOf(free).noGst).toBe(true)
    expect(patchOf(free, { ...formOf(free), noGst: false }, '84.50')).toEqual({ amount: '84.50' })
    expect(patchOf(free, formOf(free), '84.50')).toEqual({})
  })

  it('sends the job’s kind and id, and no id for "No client"', () => {
    const company = {
      kind: 'hubspot_company' as const,
      id: '9001',
      label: 'Sample Logistics Pty Ltd',
    }
    expect(patchOf(mine, { ...formOf(mine), job: company }, '84.50')).toEqual({
      job_kind: 'hubspot_company',
      job_id: '9001',
    })
    expect(patchOf(mine, { ...formOf(mine), job: NO_JOB }, '84.50')).toEqual({ job_kind: 'none' })
  })
})

describe('clearChanged', () => {
  const errors: Errors = {
    whatFor: 'Say what it was for.',
    category: 'Pick a category.',
    amount: 'Enter the amount in dollars and cents, like 84.50.',
    job: 'Pick the client again.',
  }
  const before = filled({ whatFor: '', category: '', amount: '' })

  it('takes the error off the field that was changed, and keeps the others', () => {
    expect(clearChanged(errors, before, { ...before, whatFor: 'T' })).toEqual({
      category: errors.category,
      amount: errors.amount,
      job: errors.job,
    })
    expect(clearChanged(errors, before, { ...before, category: 'travel' })).not.toHaveProperty(
      'category',
    )
  })

  it('takes the amount’s error off for the amount or the GST tick', () => {
    expect(clearChanged(errors, before, { ...before, amount: '8' })).not.toHaveProperty('amount')
    expect(clearChanged(errors, before, { ...before, noGst: true })).not.toHaveProperty('amount')
  })

  it('goes by the job itself, not by a new copy of the same job', () => {
    expect(clearChanged(errors, before, { ...before, job: { ...NO_JOB } })).toBe(errors)
    const company = { kind: 'hubspot_company' as const, id: '9001', label: 'Northwind' }
    expect(clearChanged(errors, before, { ...before, job: company })).not.toHaveProperty('job')
  })

  it('gives the same errors back when no wrong field changed', () => {
    expect(clearChanged(errors, before, { ...before, note: 'By taxi' })).toBe(errors)
    expect(clearChanged({}, before, { ...before, whatFor: 'T' })).toEqual({})
  })
})
