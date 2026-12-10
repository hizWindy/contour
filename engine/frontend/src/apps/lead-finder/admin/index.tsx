import { m } from 'motion/react'
import { useId } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { PlatformAdminGuard } from '@/auth/guard'
import { springs, useStill } from '@/components/motion'
import { PageHeader } from '@/components/page-header'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { ADMIN_GROUPS, ADMIN_TABS, adminTabAt, isWithin, type NavItem } from '@/shell/nav'

/** The name of the one list of sections, under 1200px (PLAN-V37 choice 17). */
const ADMIN_SECTION = 'Admin section'

/**
 * Narrower than 1200px: one "Admin section" list instead of the side list, so the side list never
 * leaves a section too narrow for its tables (a phone, a tablet, a small laptop).
 */
const NARROW = '(max-width: 1199px)'

/** Each group's heading and its sections, in `ADMIN_TABS`' order. */
const GROUPS = ADMIN_GROUPS.map((group) => ({
  label: group.label,
  tabs: group.tabs
    .map((to) => ADMIN_TABS.find((tab) => tab.to === to))
    .filter((tab): tab is NavItem => tab !== undefined),
}))

/**
 * The Admin page: what every project shares. It opens on Health (PLAN-V13 T1-6). Its sections are
 * links (each has its own address, so a section can be shared and the back button works), and the
 * open one shows with its purpose in one short line above it. A project's own admin, like the Lead
 * Finder's Rules, lives in that project's menu instead.
 *
 * No sideways scrolling and no second line of tabs (Al-khair, 9 and 10 Dec 2026). From 1200px the
 * 11 sections are a side list on the left in three groups, like a console's settings, and it stays
 * in view while a long section scrolls. Under 1200px, one "Admin section" list at the top holds
 * them all, in the same groups.
 */
function AdminSideList({ pathname }: { pathname: string }) {
  const still = useStill()
  const id = useId()
  return (
    <nav
      aria-label="Admin sections"
      data-slot="admin-side-list"
      className="sticky top-18 flex max-h-[calc(100dvh-5.5rem)] flex-col gap-5 self-start overflow-y-auto"
    >
      {GROUPS.map((group, index) => (
        <div key={group.label} className="flex flex-col gap-1">
          <p
            id={`${id}-${String(index)}`}
            className="px-3 text-caption font-semibold text-muted-foreground"
          >
            {group.label}
          </p>
          <ul aria-labelledby={`${id}-${String(index)}`} className="flex flex-col gap-0.5">
            {group.tabs.map(({ to, label, icon: Icon }) => {
              const here = isWithin(pathname, to)
              return (
                <li key={to}>
                  <NavLink
                    to={to}
                    className={cn(
                      'relative flex items-center gap-2.5 rounded-md px-3 py-1.5 text-ui transition-colors duration-(--duration-fast) ease-(--ease) touch:min-h-11 focus-visible:outline-offset-[-2px]',
                      here
                        ? 'font-semibold text-accent-ink'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )}
                  >
                    {/* The open section's tint slides to the next one (with reduced motion, at once). */}
                    {here ? (
                      still ? (
                        <span
                          aria-hidden="true"
                          data-slot="admin-section-mark"
                          className="absolute inset-0 rounded-md bg-accent-soft"
                        />
                      ) : (
                        <m.span
                          aria-hidden="true"
                          data-slot="admin-section-mark"
                          layoutId="admin-section"
                          transition={springs.snappy}
                          className="absolute inset-0 rounded-md bg-accent-soft"
                        />
                      )
                    ) : null}
                    <Icon aria-hidden="true" className="relative z-10 size-4 shrink-0" />
                    <span className="relative z-10 min-w-0 flex-1">{label}</span>
                  </NavLink>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

/**
 * Under 1200px: one list of every section, in its groups. Picking one opens its address, as its
 * link would. It keeps the side list's landmark, "Admin sections", so a screen reader finds it the
 * same way. Before `/admin` moves on to Health the list has no section: an empty value (not none),
 * so it stays controlled.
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
        <SelectTrigger
          id={id}
          aria-labelledby={`${id}-label`}
          className="min-w-0 flex-1 sm:max-w-72"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {GROUPS.map((group, index) => (
            <SelectGroup key={group.label}>
              {index > 0 ? <SelectSeparator /> : null}
              <SelectLabel>{group.label}</SelectLabel>
              {group.tabs.map(({ to, label, icon: Icon }) => (
                <SelectItem key={to} value={to}>
                  <Icon aria-hidden="true" className="text-muted-foreground" />
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </nav>
  )
}

function AdminContent() {
  const { pathname } = useLocation()
  const tab = adminTabAt(pathname)
  const narrow = useMediaQuery(NARROW)
  // What this section is for, above its content, so it changes with the section.
  const purpose = tab?.purpose ? (
    <p data-slot="admin-purpose" className="text-ui text-muted-foreground">
      {tab.purpose}
    </p>
  ) : null
  return (
    <>
      <PageHeader title="Admin" description="What every project shares, and whether it works." />
      {narrow ? (
        <>
          <AdminSectionList value={tab?.to ?? ''} />
          {purpose}
          <Outlet />
        </>
      ) : (
        <div data-slot="admin-layout" className="grid grid-cols-[12rem_minmax(0,1fr)] gap-x-8">
          <AdminSideList pathname={pathname} />
          <div className="flex min-w-0 flex-col gap-6">
            {purpose}
            <Outlet />
          </div>
        </div>
      )}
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
