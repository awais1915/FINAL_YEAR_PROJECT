import { Bell, LogOut, Maximize2, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { NAV, ROLE_LABEL } from '@/lib/nav'
import type { Role } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { cn } from '@/lib/utils'
import { ChatWidget } from '@/components/ChatWidget'
import { RightPanel } from '@/components/RightPanel'
import { ThemeToggle } from '@/components/ThemeToggle'

export const NOTIFICATIONS_CHANGED_EVENT = 'ips:notifications-changed'

function SidebarContent({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  return (
    <>
      <div className="flex items-center gap-3 border-b border-white/10 p-5">
        <img src="/cust-logo.png" alt="CUST" className="h-9 w-9 rounded-full bg-white p-0.5" />
        <div>
          <div className="text-sm font-semibold leading-tight text-white">Internship Placement</div>
          <div className="text-[11px] text-slate-300">University Portal</div>
        </div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Main">
        {NAV[role].map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={`/${role}/${to}`}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors hover:bg-white/10',
                isActive && 'bg-primary font-medium text-white shadow-md shadow-black/20',
              )
            }
          >
            <Icon size={17} />
            <span className="truncate">{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="m-3 rounded-xl bg-white/10 p-3 text-[11px] leading-snug text-slate-300">
        <div className="font-semibold text-white">{ROLE_LABEL[role]}</div>
        Capital University of Science &amp; Technology
      </div>
    </>
  )
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?'
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen().catch(() => undefined)
}

export function AppLayout({ role }: { role: Role }) {
  const { user, loading, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const notif = useApi<{ unread: number }>(user ? '/api/notifications?unread_only=true' : null)

  useEffect(() => {
    setOpen(false)
    const activeItem = NAV[role].find((n) => pathname.endsWith(`/${n.to}`))
    document.title = activeItem ? `${activeItem.label} · Internship Placement` : 'Internship Placement'
  }, [pathname, role])

  useEffect(() => {
    const onChanged = () => notif.reload()
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged)
  }, [notif])

  if (loading) return <div className="p-8 text-slate-500 dark:text-slate-400">Loading…</div>
  if (!user) return <Navigate to="/" replace />
  if (user.role !== role) return <Navigate to={`/${user.role}/dashboard`} replace />

  const unread = notif.data?.unread ?? 0
  const activeItem = NAV[role].find((n) => pathname.endsWith(`/${n.to}`))
  const title = activeItem?.label ?? 'Internship Placement'
  const showPanel = pathname.endsWith('/dashboard')

  return (
    <div className="flex min-h-screen bg-[#eef3fc] dark:bg-slate-950">
      {/* Desktop / large tablet blue sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-navy text-slate-200 dark:bg-slate-950 dark:border-r dark:border-slate-800 lg:flex">
        <SidebarContent role={role} />
      </aside>

      {/* Mobile / small tablet drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-navy text-slate-200 dark:bg-slate-950 shadow-xl">
            <button
              onClick={() => setOpen(false)}
              aria-label="Close menu"
              className="absolute right-2 top-3 rounded p-1 text-white hover:bg-white/10"
            >
              <X size={20} />
            </button>
            <SidebarContent role={role} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-slate-200/70 bg-white/85 px-3 backdrop-blur sm:px-6 dark:border-slate-800 dark:bg-slate-900/85">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 lg:hidden dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Menu size={22} />
            </button>
            <h1 className="truncate text-lg font-bold text-primary-dark dark:text-blue-300">{title}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              onClick={toggleFullscreen}
              aria-label="Toggle full screen"
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 sm:inline-flex dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Maximize2 size={17} />
            </button>
            <Link
              to={`/${role}/notifications`}
              aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Bell size={18} />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-bold text-white">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </Link>
            <ThemeToggle />
            <div className="ml-1 flex items-center gap-2 rounded-full bg-slate-100 py-1 pl-1 pr-3 dark:bg-slate-800">
              <span aria-hidden className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{initials(user.full_name)}</span>
              <div className="hidden text-left leading-tight sm:block">
                <div className="max-w-[10rem] truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{user.full_name}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{ROLE_LABEL[role]}</div>
              </div>
            </div>
            <button
              onClick={logout}
              className="flex h-9 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              aria-label="Sign out"
            >
              <LogOut size={15} /> <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        </header>
        <div className="flex min-w-0 flex-1 gap-6 p-4 sm:p-6">
          <main className="min-w-0 flex-1">
            <Outlet />
          </main>
          {showPanel && <RightPanel role={role} />}
        </div>
      </div>
      {!pathname.endsWith('/assistant') && <ChatWidget />}
    </div>
  )
}
