/**
 * The lead card's six tabs (PLAN-V34 T4-4, choice 26), in order, and the card's address with one
 * of them open (choice 28): `/leads/{id}?tab=who` opens on Who to call, and the address with no
 * `?tab=`, or one it doesn't know, opens on Why call now.
 */
export const CARD_TABS = [
  { id: 'why', label: 'Why call now' },
  { id: 'who', label: 'Who to call' },
  { id: 'size', label: 'Size and office' },
  { id: 'score', label: 'Score and checks' },
  { id: 'facts', label: 'Facts' },
  { id: 'hubspot', label: 'HubSpot and research' },
] as const

export type CardTabId = (typeof CARD_TABS)[number]['id']

/** The tab a card opens on. */
export const FIRST_TAB: CardTabId = 'why'

/** The tab an address names, or the first tab. */
export function cardTab(value: string | null | undefined): CardTabId {
  return CARD_TABS.find((tab) => tab.id === value)?.id ?? FIRST_TAB
}

/** The lead's own page, open on `tab`. The first tab needs no `?tab=`. */
export function leadHref(leadId: string, tab: CardTabId = FIRST_TAB): string {
  return tab === FIRST_TAB ? `/leads/${leadId}` : `/leads/${leadId}?tab=${tab}`
}
