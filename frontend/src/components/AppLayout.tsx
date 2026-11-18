import { Bell, LogOut, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { NAV, ROLE_LABEL } from '@/lib/nav'
import type { Role } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { cn } from '@/lib/utils'
import { ChatWidget } from '@/components/ChatWidget'
import { ThemeToggle } from '@/components/ThemeToggle'

export const NOTIFICATIONS_CHANGED_EVENT = 'ips:notifications-changed'

function SidebarContent({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  return (
    <>
      <div className="flex items-center gap-3 border-b border-white/10 p-4">
        <img src="/cust-logo.png" alt="CUST" className="h-9 w-9 rounded-full bg-white p-0.5" />
        <div>
          <div className="text-sm font-semibold leading-tight text-white">Internship Placement</div>
          <div className="text-[11px] text-slate-300">University Portal</div>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {NAV[role].map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={`/${role}/${to}`}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-white/10',
                isActive && 'bg-primary text-white font-medium',
              )
            }
          >
            <Icon size={17} />
            <span className="truncate">{label}</span>
          </NavLink>
        ))}
      </nav>
    </>
  )
}

export function AppLayout({ role }: { role: Role }) {
  const { user, loading, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const notif = useApi<{ unread: number }>(user ? '/api/notifications?unread_only=true' : null)

  useEffect(() => setOpen(false), [pathname])

  useEffect(() => {
    const onChanged = () => notif.reload()
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged)
  }, [notif])

  if (loading) return <div className="p-8 text-slate-500 dark:text-slate-400">Loading…</div>
  if (!user) return <Navigate to="/" replace />
  if (user.role !== role) return <Navigate to={`/${user.role}/dashboard`} replace />

  const unread = notif.data?.unread ?? 0

  return (
    <div className="flex min-h-screen">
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
        <header className="flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-6 dark:border-slate-800 dark:bg-slate-900 transition-colors duration-200">
          <div className="flex min-w-0 items-center gap-2">
            <button
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              className="rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 lg:hidden"
            >
              <Menu size={22} />
            </button>
            <span className="truncate text-sm font-medium text-slate-600 dark:text-slate-300">
              {ROLE_LABEL[role]}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Link
              to={`/${role}/notifications`}
              aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Bell size={18} />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </Link>
            <ThemeToggle />
            <div className="hidden text-right text-sm leading-tight sm:block">
              <div className="font-medium text-slate-900 dark:text-slate-100">{user.full_name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{user.email}</div>
            </div>
            <button
              onClick={logout}
              className="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition"
              aria-label="Sign out"
            >
              <LogOut size={15} /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4 sm:p-6 bg-slate-50/70 dark:bg-slate-950 transition-colors duration-200">
          <Outlet />
        </main>
      </div>
      <ChatWidget />
    </div>
  )
}
