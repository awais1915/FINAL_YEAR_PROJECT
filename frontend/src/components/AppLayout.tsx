import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { NAV, ROLE_LABEL } from '@/lib/nav'
import type { Role } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ThemeToggle } from '@/components/ThemeToggle'

function SidebarContent({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col justify-between">
      <div>
        {/* Brand Header */}
        <div className="flex items-center gap-3 border-b border-slate-100 p-5 dark:border-slate-800/80">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 p-1 dark:bg-primary/20">
            <img src="/cust-logo.png" alt="CUST" className="h-8 w-8 object-contain" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                InternSync
              </span>
              <span className="inline-flex items-center rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary dark:bg-primary/20 dark:text-blue-300">
                CUST
              </span>
            </div>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
              Placement & Monitoring
            </div>
          </div>
        </div>

        {/* Navigation Categories */}
        <div className="px-3 pt-4 pb-2">
          <span className="px-3 text-[11px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
            Portal Menu
          </span>
        </div>

        <nav className="space-y-1 px-3">
          {NAV[role].map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={`/${role}/${to}`}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150',
                  isActive
                    ? 'bg-primary text-white shadow-xs font-semibold'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    size={18}
                    className={cn(
                      'shrink-0 transition-colors',
                      isActive
                        ? 'text-white'
                        : 'text-slate-400 group-hover:text-slate-700 dark:text-slate-500 dark:group-hover:text-slate-300'
                    )}
                  />
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      {/* Footer University Tag */}
      <div className="p-4 border-t border-slate-100 dark:border-slate-800/80">
        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-900/60 dark:text-slate-400 border border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
            <Sparkles size={14} className="text-primary" />
            <span>Academic Portal</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Fall 2026 Session • Dept. of Software Engineering
          </div>
        </div>
      </div>
    </div>
  )
}

export function AppLayout({ role }: { role: Role }) {
  const { user, loading, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => setOpen(false), [pathname])

  if (loading) return <div className="p-8 text-slate-500 dark:text-slate-400">Loading portal…</div>
  if (!user) return <Navigate to="/" replace />
  if (user.role !== role) return <Navigate to={`/${user.role}/dashboard`} replace />

  const userInitials = user.full_name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('')

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] dark:bg-[#090D16] transition-colors duration-200">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200/80 bg-white dark:border-slate-800/80 dark:bg-slate-950 lg:flex">
        <SidebarContent role={role} />
      </aside>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={() => setOpen(false)} />
          <aside className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl dark:bg-slate-950">
            <button
              onClick={() => setOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              <X size={18} />
            </button>
            <SidebarContent role={role} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Modern Dentexa-style Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/90 sm:px-8">
          <div className="flex min-w-0 items-center gap-3 flex-1 max-w-md">
            <button
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden cursor-pointer"
            >
              <Menu size={20} />
            </button>

            {/* Quick Search Bar */}
            <div className="relative w-full hidden sm:block">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
              />
              <input
                type="text"
                placeholder="Search anything (internships, students, logs)..."
                className="h-10 w-full rounded-xl border border-slate-200/80 bg-slate-50/70 pl-9 pr-4 text-xs text-slate-700 placeholder:text-slate-400 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          {/* Right Action Icons & User Profile Pill */}
          <div className="flex shrink-0 items-center gap-2.5 sm:gap-4">
            <ThemeToggle className="rounded-xl border-slate-200/80 dark:border-slate-800" />

            {/* Notification Button */}
            <button
              type="button"
              title="Notifications"
              className="relative hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 shadow-2xs hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Bell size={17} />
              <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-primary" />
            </button>

            {/* User Profile Pill */}
            <div className="flex items-center gap-3 pl-2 sm:border-l sm:border-slate-200/80 sm:dark:border-slate-800">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-primary to-blue-400 text-xs font-bold text-white shadow-2xs">
                {userInitials || 'ST'}
              </div>
              <div className="hidden text-left text-xs leading-tight sm:block">
                <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1">
                  <span>{user.full_name}</span>
                  <ChevronDown size={12} className="text-slate-400" />
                </div>
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {ROLE_LABEL[role]}
                </div>
              </div>
              <button
                onClick={logout}
                title="Sign out"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition cursor-pointer"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>

        {/* Dashboard Canvas */}
        <main className="min-w-0 flex-1 p-4 sm:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
