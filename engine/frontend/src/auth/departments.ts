/**
 * Contour's departments (1 Jan 2027, Al-khair's ask), in the order the People tab lists them, with
 * the ticks each one starts with. It is the server's list (`core/auth/departments.py`), kept here
 * too so Add a person can show the ticks before they are saved. The server's test
 * (`tests/core/test_departments.py`) reads this file and fails when the two differ, so keep each
 * department in this shape: key, label, features, every tick written out.
 *
 * A department opens nothing by itself: it sets a person's ticks, and the server checks those. The
 * Lead Finder is in none, because who may use it goes by person. Design, Pre-construction and Other
 * have no tick yet; everyone can still send their own claims.
 */
import type { Person } from '@/api/hooks'
import type { Feature } from './can'

export type Department = NonNullable<Person['department']>

interface DepartmentItem {
  key: Department
  label: string
  features: readonly Feature[]
}

export const DEPARTMENTS: readonly DepartmentItem[] = [
  {
    key: 'management',
    label: 'Management',
    features: [
      'strategy_meeting.join',
      'strategy_meeting.run',
      'dashboards.overview',
      'dashboards.bd',
      'dashboards.sales',
      'dashboards.claims',
      'dashboards.card_coding',
      'dashboards.ops',
      'dashboards.strategy',
    ],
  },
  {
    key: 'bd_sales',
    label: 'BD and Sales',
    features: [
      'companies.companies',
      'companies.call_logs',
      'companies.meetings',
      'companies.call_prep',
      'companies.deals',
    ],
  },
  {
    key: 'finance',
    label: 'Finance',
    features: [
      'dashboards.claims',
      'dashboards.card_coding',
      'finance.approve',
      'finance.card_coding',
    ],
  },
  { key: 'ops', label: 'Ops', features: ['dashboards.ops', 'ops.jobs'] },
  { key: 'design', label: 'Design', features: [] },
  { key: 'pre_construction', label: 'Pre-construction', features: [] },
  { key: 'other', label: 'Other', features: [] },
]

/** The department's name on screen, or null with none. */
export function departmentLabel(key: Department | null | undefined): string | null {
  return DEPARTMENTS.find((item) => item.key === key)?.label ?? null
}

/** The ticks a department starts with, or null with no department: the role decides then. */
export function departmentFeatures(key: Department | null | undefined): readonly Feature[] | null {
  return DEPARTMENTS.find((item) => item.key === key)?.features ?? null
}
