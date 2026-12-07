/**
 * A job's money (PLAN-V35 T4-3): whole cents in and out, never a float; a typed amount read
 * kindly; and only a value that truly can't be read gets an error.
 */
import { describe, expect, it } from 'vitest'
import {
  audField,
  audText,
  CENTS_MAX,
  centsToDecimal,
  MONEY_HELP,
  parseAud,
  parsePercent,
  PERCENT_HELP,
  spentShare,
} from './money'

describe('writing an amount', () => {
  it('writes whole cents as dollars, with cents only when there are some', () => {
    expect(centsToDecimal(125_050)).toBe('1250.50')
    expect(centsToDecimal(5)).toBe('0.05')
    expect(centsToDecimal(-500_000)).toBe('-5000.00')
    expect(audText(125_000_000)).toBe('A$1,250,000')
    expect(audText(125_050)).toBe('A$1,250.50')
    expect(audText(0)).toBe('A$0')
    expect(audText(-500_000)).toBe('-A$5,000')
  })

  it('never loses a cent to a float', () => {
    // 0.1 + 0.2 as floats is 0.30000000000000004; as cents it is 30.
    expect(audText(10 + 20)).toBe('A$0.30')
    expect(audText(CENTS_MAX)).toBe('A$1,000,000,000')
    expect(audText(CENTS_MAX - 1)).toBe('A$999,999,999.99')
  })

  it('fills a field with the amount as it would be typed', () => {
    expect(audField(125_000_000)).toBe('1,250,000')
    expect(audField(125_050)).toBe('1,250.50')
    expect(audField(null)).toBe('')
    expect(audField(undefined)).toBe('')
  })
})

describe('reading a typed amount', () => {
  it.each([
    ['1,500,000', 150_000_000],
    ['$1.5M', 150_000_000],
    ['1.5m', 150_000_000],
    ['A$1500000', 150_000_000],
    ['AUD 1,500,000.00', 150_000_000],
    ['1.5 million', 150_000_000],
    ['250k', 25_000_000],
    ['250 thousand', 25_000_000],
    ['1250.5', 125_050],
    ['1,250.50', 125_050],
    ['0.07', 7],
    ['.5', 50],
    ['0', 0],
    ['1b', CENTS_MAX],
    ['1.005k', 100_500],
  ])('reads %s', (typed, cents) => {
    expect(parseAud(typed)).toEqual({ ok: true, value: cents })
  })

  it('reads nothing typed as no amount', () => {
    expect(parseAud('')).toEqual({ ok: true, value: null })
    expect(parseAud('   ')).toEqual({ ok: true, value: null })
  })

  it('reads the amounts a float would get wrong', () => {
    // 1.15 * 100 is 114.99999999999999 as a float.
    expect(parseAud('1.15')).toEqual({ ok: true, value: 115 })
    expect(parseAud('4.35')).toEqual({ ok: true, value: 435 })
    expect(parseAud('1,000,000.29')).toEqual({ ok: true, value: 100_000_029 })
  })

  it.each(['abc', '12 dollars', '1.2.3', '$', '.', 'k', '1e6', '1,5x'])(
    "says it can't read %s",
    (typed) => {
      expect(parseAud(typed)).toEqual({ ok: false, error: MONEY_HELP })
    },
  )

  it('refuses an amount finer than a cent, instead of rounding it', () => {
    const read = parseAud('10.005')
    expect(read.ok).toBe(false)
    expect(read).toMatchObject({ error: 'Use dollars and cents, like 1,250.50.' })
    expect(parseAud('1.000000001m').ok).toBe(false)
    expect(parseAud('1.0000001m')).toEqual({ ok: true, value: 100_000_010 })
    // Zeros at the end are no finer.
    expect(parseAud('10.5000')).toEqual({ ok: true, value: 1050 })
  })

  it('refuses more than the server keeps', () => {
    expect(parseAud('1,000,000,000.01').ok).toBe(false)
    expect(parseAud('2b').ok).toBe(false)
    expect(parseAud('99999999999999999999').ok).toBe(false)
  })

  it('lets a minus through only for a credit', () => {
    expect(parseAud('-5,000')).toEqual({ ok: false, error: "This can't be below zero." })
    expect(parseAud('-5,000', true)).toEqual({ ok: true, value: -500_000 })
    expect(parseAud('−5k', true)).toEqual({ ok: true, value: -500_000 })
    expect(parseAud('-0', true)).toEqual({ ok: true, value: 0 })
  })
})

describe('the share of work done', () => {
  it('reads a whole number from 0 to 100, with or without the sign', () => {
    expect(parsePercent('60')).toEqual({ ok: true, value: 60 })
    expect(parsePercent('60 %')).toEqual({ ok: true, value: 60 })
    expect(parsePercent('0')).toEqual({ ok: true, value: 0 })
    expect(parsePercent('100%')).toEqual({ ok: true, value: 100 })
    expect(parsePercent('')).toEqual({ ok: true, value: null })
  })

  it.each(['101', '-1', '60.5', 'half', '1000'])("says it can't read %s", (typed) => {
    expect(parsePercent(typed)).toEqual({ ok: false, error: PERCENT_HELP })
  })
})

describe('spent as a share of the budget', () => {
  it('is a whole per cent, rounded half up, and can pass 100', () => {
    expect(spentShare(100_000_000, 125_000_000)).toBe(80)
    expect(spentShare(1, 3)).toBe(33)
    expect(spentShare(1, 2)).toBe(50)
    expect(spentShare(1, 200)).toBe(1)
    expect(spentShare(130_000_000, 125_000_000)).toBe(104)
    expect(spentShare(0, 125_000_000)).toBe(0)
  })

  it('is nothing with no budget to hold it against', () => {
    expect(spentShare(100, null)).toBeNull()
    expect(spentShare(100, 0)).toBeNull()
    expect(spentShare(100, -5)).toBeNull()
  })
})
