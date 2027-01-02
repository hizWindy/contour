/** A double Enter or a double tap counts as one press (PLAN-V41 T1-2, `press-guard.ts`). */
import { fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UNDO_GUARD_MS } from './hold-undo'
import { endGuard, guardPresses } from './press-guard'

let button: HTMLButtonElement
let input: HTMLInputElement
const pressed = vi.fn()
const keyed = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  button = document.createElement('button')
  button.addEventListener('click', () => {
    pressed()
  })
  button.addEventListener('keydown', (event) => {
    keyed(event.key)
  })
  input = document.createElement('input')
  input.addEventListener('keydown', (event) => {
    keyed(event.key)
  })
  document.body.append(button, input)
})

afterEach(() => {
  endGuard()
  button.remove()
  input.remove()
})

describe('guardPresses', () => {
  it('takes no click for 0.4 seconds, then takes one as usual', () => {
    guardPresses()
    fireEvent.click(button)
    vi.advanceTimersByTime(UNDO_GUARD_MS - 1)
    fireEvent.click(button)
    expect(pressed).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    fireEvent.click(button)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it.each(['Enter', ' '])('takes no "%s" for 0.4 seconds, and a fresh one after', (key) => {
    guardPresses()
    expect(fireEvent.keyDown(button, { key })).toBe(false) // stopped: no click follows it
    expect(keyed).not.toHaveBeenCalled()
    fireEvent.keyUp(button, { key })

    vi.advanceTimersByTime(UNDO_GUARD_MS)
    expect(fireEvent.keyDown(button, { key })).toBe(true)
    expect(keyed).toHaveBeenCalledTimes(1)
  })

  it('takes nothing from a key held down since the press, however long, until it is let go', () => {
    guardPresses()
    vi.advanceTimersByTime(UNDO_GUARD_MS)
    for (let count = 0; count < 20; count += 1) {
      vi.advanceTimersByTime(33)
      expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false)
    }
    expect(keyed).not.toHaveBeenCalled()

    fireEvent.keyUp(button, { key: 'Enter' })
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true)
    expect(keyed).toHaveBeenCalledTimes(1)
  })

  it('takes nothing from the second press of a double Enter, held down past the moment', () => {
    guardPresses()
    fireEvent.keyUp(button, { key: 'Enter' }) // the first press comes up
    vi.advanceTimersByTime(200)
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(false)
    vi.advanceTimersByTime(300)
    expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false)
  })

  it('leaves Esc, other keys and typing alone', () => {
    guardPresses()
    expect(fireEvent.keyDown(button, { key: 'Escape' })).toBe(true)
    expect(fireEvent.keyDown(button, { key: 'j' })).toBe(true)
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(input, { key: ' ' })).toBe(true)
    expect(keyed.mock.calls.flat()).toEqual(['Escape', 'j', 'Enter', ' '])
  })

  it('starts its moment again with each press', () => {
    guardPresses()
    vi.advanceTimersByTime(300)
    guardPresses()
    vi.advanceTimersByTime(300)
    fireEvent.click(button)
    expect(pressed).not.toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    fireEvent.click(button)
    expect(pressed).toHaveBeenCalledTimes(1)
  })
})
