/**
 * A card line's receipt address (PLAN-V35 T3-4), only when it is the receipt's own route on this
 * site. The server sends it (`CardReceiptOut.url`); anything else there is never made a link or a
 * picture. The checks before a file is sent are Claims' own (`../claims/receipt.ts`).
 */
const RECEIPT_PATH =
  /^\/api\/v1\/finance\/card\/lines\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/receipt$/i

export function lineReceiptHref(url: string | null | undefined): string | null {
  return typeof url === 'string' && RECEIPT_PATH.test(url) ? url : null
}
