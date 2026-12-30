/**
 * A project's panel in the address (PLAN-V40 choices 41 and 43): `?project=` and `?panel=`, kept
 * with whatever else the page's address holds.
 */
import { describe, expect, it } from 'vitest'
import { asPanelTab, closePanel, openPanel, readPanelTab, writePanelTab } from './panel-tab'

describe("a project's panel in the address", () => {
  it('reads the tab, and Status for none or one it does not know', () => {
    expect(readPanelTab(new URLSearchParams('panel=actions'))).toBe('actions')
    expect(readPanelTab(new URLSearchParams('panel=meetings'))).toBe('meetings')
    expect(readPanelTab(new URLSearchParams('panel=win-plan'))).toBe('win-plan')
    expect(readPanelTab(new URLSearchParams('project=p1'))).toBe('status')
    expect(asPanelTab('nonsense')).toBe('status')
  })

  it('writes the tab in place, and takes Status out', () => {
    const at = new URLSearchParams('project=p1&tab=cr')
    expect(writePanelTab(at, 'actions').toString()).toBe('project=p1&tab=cr&panel=actions')
    expect(writePanelTab(writePanelTab(at, 'actions'), 'status').toString()).toBe(
      'project=p1&tab=cr',
    )
  })

  it('opens a project on Status, or on the tab it was on for a step', () => {
    const at = new URLSearchParams('project=p1&panel=meetings&q=jo')
    expect(openPanel(at, 'p2').toString()).toBe('project=p2&q=jo')
    expect(openPanel(at, 'p2', { keepTab: true }).toString()).toBe('project=p2&panel=meetings&q=jo')
  })

  it('closes with the project and its tab both gone, and the rest kept', () => {
    const at = new URLSearchParams('view=everyone&project=p1&panel=actions&q=jo')
    expect(closePanel(at).toString()).toBe('view=everyone&q=jo')
    expect(at.has('project')).toBe(true)
  })
})
