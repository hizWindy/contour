/**
 * Made-up claims for Finance's tests (PLAN-V35 T2-3): Jo Sample sends them, Pat Sample approves
 * them, and Northwind is the client job. No real person, company or bank.
 */
import type { SignIn } from '@/api/hooks/auth'
import type {
  ApproverClaims,
  Claim,
  ClaimFormInfo,
  ClaimsPage,
  ClaimSkipped,
} from '@/api/hooks/finance'
import type { Feature } from '@/auth/can'

export const JO = { id: '11111111-2222-3333-4444-555555555555', name: 'Jo Sample' }
export const PAT = { id: '22222222-3333-4444-5555-666666666666', name: 'Pat Sample' }

export const CLAIM_ID = 'aaaaaaaa-0000-4000-8000-000000000001'
export const SECOND_ID = 'aaaaaaaa-0000-4000-8000-000000000002'
export const THIRD_ID = 'aaaaaaaa-0000-4000-8000-000000000003'
export const OWN_ID = 'aaaaaaaa-0000-4000-8000-000000000004'

export function receiptUrl(id: string): string {
  return `/api/v1/finance/claims/${id}/receipt`
}

/** A claim of Jo's, just sent, as Jo reads it. */
export function claim(over: Partial<Claim> = {}): Claim {
  const id = over.id ?? CLAIM_ID
  return {
    id,
    person: JO,
    mine: true,
    spent_on: '2026-12-04',
    what_for: 'Taxi to the Northwind site',
    category: { key: 'travel', name: 'Travel', active: true },
    job: {
      kind: 'ops_job',
      id: 'bbbbbbbb-0000-4000-8000-000000000001',
      label: 'Northwind fit-out',
    },
    amount: '84.50',
    gst: '7.68',
    note: null,
    status: 'sent',
    status_word: 'Sent',
    sent_at: '2026-12-04T03:10:00Z',
    updated_at: '2026-12-04T03:10:00.000001Z',
    days_waiting: 3,
    decided_by: null,
    decided_at: null,
    send_back_note: null,
    paid_on: null,
    paid_by: null,
    receipt: {
      content_type: 'image/jpeg',
      size_bytes: 182_000,
      added_at: '2026-12-04T03:10:00Z',
      url: receiptUrl(id),
    },
    flags: [],
    flag_words: [],
    actions: ['edit', 'withdraw'],
    ...over,
  }
}

/** Jo's claim as an approver (Pat) reads it: not Pat's own, and Pat may decide it. */
export function toApprove(over: Partial<Claim> = {}): Claim {
  return claim({ mine: false, actions: ['approve', 'send_back'], ...over })
}

/** A claim sent back to Jo by Pat, with what needs fixing. */
export function sentBack(over: Partial<Claim> = {}): Claim {
  return claim({
    status: 'sent_back',
    status_word: 'Sent back',
    days_waiting: null,
    decided_by: PAT,
    decided_at: '2026-12-05T01:00:00Z',
    send_back_note: 'The receipt is cut off. Please add the whole receipt.',
    ...over,
  })
}

export const FORM: ClaimFormInfo = {
  categories: [
    { key: 'travel', name: 'Travel', active: true },
    { key: 'meals', name: 'Meals', active: true },
    { key: 'materials', name: 'Materials', active: true },
  ],
  claim_limit: '500.00',
  file_max_bytes: 2 * 1024 * 1024,
  file_types: ['image/jpeg', 'image/png', 'application/pdf'],
  amount_max: '100000.00',
  can_send: true,
  can_approve: false,
}

export function myPage(items: Claim[], total = items.length): ClaimsPage {
  return { items, total, limit: 25, offset: 0 }
}

export function approverPage(items: Claim[], over: Partial<ApproverClaims> = {}): ApproverClaims {
  return {
    items,
    total: items.length,
    amount_total: '1240.00',
    limit: 25,
    offset: 0,
    people: [JO, PAT],
    claim_limit: '500.00',
    // Every Sent claim but the reader's own: here, the ones on the page they may approve.
    to_approve: items.filter((item) => item.actions.includes('approve')).length,
    can_decide: true,
    ...over,
  }
}

export function skipped(id: string, reason: ClaimSkipped['reason'], detail = ''): ClaimSkipped {
  return { id, reason, detail }
}

/** Who is signed in. Finance has an open page on this backend unless `openApps` says otherwise. */
export function signedIn(
  role: 'platform_admin' | 'admin' | 'staff' | 'viewer',
  features: Feature[] = [],
  who: { id: string; name: string } = JO,
  openApps: readonly string[] = ['finance'],
): SignIn {
  return {
    state: 'signed_in',
    user: {
      id: who.id,
      email: 'sample@example.test',
      username: 'sample',
      name: who.name,
      position: null,
      role,
      apps: [...new Set(features.map((feature) => feature.split('.')[0] ?? ''))],
      features,
    },
    platformAdminName: 'Al Sample',
    ...(openApps.length > 0 ? { openApps } : {}),
  }
}

/** A JPEG's first bytes, then padding to `size` bytes. */
export function jpegFile(name = 'receipt.jpg', size = 2048): File {
  const bytes = new Uint8Array(size)
  bytes.set([0xff, 0xd8, 0xff, 0xe0])
  return new File([bytes], name, { type: 'image/jpeg' })
}

export function pngFile(name = 'receipt.png', size = 2048): File {
  const bytes = new Uint8Array(size)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return new File([bytes], name, { type: 'image/png' })
}

export function pdfFile(name = 'receipt.pdf', size = 2048): File {
  const bytes = new Uint8Array(size)
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d])
  return new File([bytes], name, { type: 'application/pdf' })
}

/** A file that only says it is a picture: its bytes are text. */
export function fakePhoto(name = 'notes.jpg'): File {
  return new File(['just some words, not a picture'], name, { type: 'image/jpeg' })
}
