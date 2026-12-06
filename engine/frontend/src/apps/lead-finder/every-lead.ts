/**
 * Every lead, Discards too: what the Lead Finder's Home card and its status line count from (the
 * same read, `GET /lead-finder/leads/facets`). A small file of its own, so the status line, which
 * loads late, doesn't bring the card's words with it (PLAN-V33 T5-1).
 */
import { EVERY_TIER } from '@/lib/labels'

export const EVERY_LEAD = { tier: [...EVERY_TIER] }
