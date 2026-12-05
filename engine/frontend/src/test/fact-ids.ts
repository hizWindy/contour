/**
 * Fact ids shown as text (PLAN-V32 choice 6): an AI line cites facts by codes like C1 (a call), F3
 * (a deal fact), R1 (the research report) and W2 (a web page). The codes stay in the data, and a
 * page says where a line came from in words. This finds any code a person could read or hear: in
 * each piece of text on its own (so "2026" next to "C1" can't hide one), and in the names and
 * hints a screen reader or a tooltip gives.
 *
 *     expect(factIdsShown(document.body)).toEqual([])
 */
const FACT_ID = /\b[CFRW]\d{1,3}\b/g

export function factIdsShown(root: Element): string[] {
  const found: string[] = []
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    found.push(...(node.textContent?.match(FACT_ID) ?? []))
  }
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const name of ['aria-label', 'title', 'alt']) {
      found.push(...(element.getAttribute(name)?.match(FACT_ID) ?? []))
    }
  }
  return found
}
