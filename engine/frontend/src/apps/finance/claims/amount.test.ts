/**
 * A claim's amount (PLAN-V35 T2-3): typed as dollars and cents, tidied as text, never a number.
 */
import { describe, expect, it } from 'vitest'
import { amountText, checkAmount, isNoGst, isOverLimit } from './amount'

describe('amountText', () => {
  it.each([
    ['84.50', '84.50'],
    ['84.5', '84.50'],
    ['84', '84.00'],
    ['$84.50', '84.50'],
    ['A$1,250', '1250.00'],
    ['a$ 1 250.5', '1250.50'],
    ['  0084.50 ', '84.50'],
    ['.5', '0.50'],
    ['5.', '5.00'],
    ['0', '0.00'],
    ['100000', '100000.00'],
  ])('reads %s as %s', (typed, text) => {
    expect(amountText(typed)).toBe(text)
  })

  it.each(['', ' ', 'ten', '-5', '12.345', '1.2.3', '$', '1e3', '1234567', '84,50.1.0', '８４'])(
    'refuses %s',
    (typed) => {
      expect(amountText(typed)).toBeNull()
    },
  )

  it('keeps every cent of an amount a float would lose', () => {
    // 0.1 + 0.2 isn't 0.3 as a number: the text never goes through one.
    expect(amountText('0.30')).toBe('0.30')
    expect(amountText('99999.99')).toBe('99999.99')
    expect(amountText('1,000.10')).toBe('1000.10')
  })
})

describe('checkAmount', () => {
  it('gives the strict text for an amount above zero and within the limit', () => {
    expect(checkAmount('A$84.5', '100000.00')).toEqual({ ok: true, text: '84.50' })
    expect(checkAmount('100000', '100000.00')).toEqual({ ok: true, text: '100000.00' })
    expect(checkAmount('0.01', '100000.00')).toEqual({ ok: true, text: '0.01' })
  })

  it('says why not: unreadable, zero, or more than one claim can be for', () => {
    expect(checkAmount('ten', '100000.00')).toEqual({ ok: false, why: 'unreadable' })
    expect(checkAmount('0', '100000.00')).toEqual({ ok: false, why: 'zero' })
    expect(checkAmount('0.00', '100000.00')).toEqual({ ok: false, why: 'zero' })
    expect(checkAmount('100000.01', '100000.00')).toEqual({ ok: false, why: 'too_big' })
  })
})

describe('the claim limit and GST', () => {
  it('is over the limit only above it: a claim of exactly the limit is not', () => {
    expect(isOverLimit('500', '500.00')).toBe(false)
    expect(isOverLimit('500.01', '500.00')).toBe(true)
    expect(isOverLimit('nonsense', '500.00')).toBe(false)
    expect(isOverLimit('900', null)).toBe(false)
  })

  it('reads a claim with no GST from the server’s own text', () => {
    expect(isNoGst('0.00')).toBe(true)
    expect(isNoGst('0')).toBe(true)
    expect(isNoGst('7.68')).toBe(false)
  })
})
