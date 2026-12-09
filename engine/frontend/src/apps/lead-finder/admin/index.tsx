import { useId } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { PlatformAdminGuard } from '@/auth/guard'
import { TabIndicator } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { ADMIN_TABS, adminTabAt, isWithin } from '@/shell/nav'

/** The name of the phone's list of tabs (PLAN-V37 choice 17). */
const ADMIN_SECTION = 'Admin section'

/**
 * The Admin page: what every project shares. It opens on Health (PLAN-V13 T1-6). Its tabs are links
 * (each tab has its own address, so a tab can be shared and the back button works), and the open
 * tab shows below them, with its purpose in one short line between. A project's own admin, like the
 * Lead Finder's Rules, lives in that project's menu instead.
 *
 * The selected tab has an accent underline that slides from the old tab to the new one (the motion
 * kit's `TabIndicator`; with reduced motion it just moves).
 *
 * No sideways scrolling (PLAN-V37 T3-1, choice 17; Al-khair scrolled the row on his laptop, 9 Dec
 * 2026). Where the row doesn't fit, the tabs wrap onto a second line, each in its place. The 11
 * tabs need about 1,105px: one line at 1440px with the menu open, two at 1366, 1280 and 1024 (TBC
 * at Al-khair's look: the second line pushes the page about 40px down). On a phone (under 640px),
 * one "Admin section" list at the top holds every tab instead, so the page doesn't start lower.
 */
function AdminTabs({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="Admin sections" className="-mt-2 flex flex-wrap gap-x-1 border-b">
      {ADMIN_TABS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            cn(
              'relative flex shrink-0 items-center gap-2 rounded-t-md px-2.5 py-2 text-ui whitespace-nowrap transition-colors touch:min-h-11 duration-(--duration-fast) ease-(--ease)',
              isActive
                ? 'font-semibold text-foreground'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )
          }
        >
          <Icon aria-hidden="true" className="size-4" />
          <span>{label}</span>
          <TabIndicator group="admin-tabs" active={isWithin(pathname, to)} />
        </NavLink>
      ))}
    </nav>
  )
}

/**
 * The phone's one list of every tab. Picking one opens its address, as its tab would. It keeps the
 * tabs' landmark, "Admin sections", so a screen reader finds it the same way. Before `/admin`
 * moves on to Health the list has no tab: an empty value (not none), so it stays controlled.
 */
function AdminSectionList({ value }: { value: string }) {
  const navigate = useNavigate()
  const id = useId()
  return (
    <nav
      aria-label="Admin sections"
      data-slot="admin-section"
      className="-mt-2 flex items-center gap-3"
    >
      <label id={`${id}-label`} htmlFor={id} className="shrink-0 text-ui text-muted-foreground">
        {ADMIN_SECTION}
      </label>
      <Select
        value={value}
        onValueChange={(to) => {
          void navigate(to)
        }}
      >
        <SelectTrigger id={id} aria-labelledby={`${id}-label`} className="min-w-0 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ADMIN_TABS.map(({ to, label, icon: Icon }) => (
            <SelectItem key={to} value={to}>
              <Icon aria-hidden="true" className="text-muted-foreground" />
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </nav>
  )
}

function AdminContent() {
  const { pathname } = useLocation()
  const tab = adminTabAt(pathname)
  const phone = useMediaQuery(PHONE)
  return (
    <>
      <PageHeader title="Admin" description="What every project shares, and whether it works." />
      {phone ? <AdminSectionList value={tab?.to ?? ''} /> : <AdminTabs pathname={pathname} />}
      {/* What this tab is for, under the tabs and above its content, so it changes with the tab. */}
      {tab?.purpose ? (
        <p data-slot="admin-purpose" className="text-ui text-muted-foreground">
          {tab.purpose}
        </p>
      ) : null}
      <Outlet />
    </>
  )
}

export default function AdminPage() {
  return (
    <PlatformAdminGuard>
      <AdminContent />
    </PlatformAdminGuard>
  )
}
