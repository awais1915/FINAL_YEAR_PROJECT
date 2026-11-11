import { LogOut, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { NAV, ROLE_LABEL } from '@/lib/nav'
import type { Role } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ChatWidget } from '@/components/ChatWidget'
import { ThemeToggle } from '@/components/ThemeToggle'

function SidebarContent({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  return (
    <>
      <div className="flex items-center gap-3 border-b border-white/10 p-4">
        <img src="/cust-logo.png" alt="CUST" className="h-10 w-10 rounded-full bg-white p-0.5" />
        <div className="text-sm font-semibold leading-tight text-white">Internship Placement System</div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {NAV[role].map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={`/${role}/${to}`}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors hover:bg-white/10',
                isActive && 'bg-primary text-white font-medium',
              )
            }
          >
            <Icon size={18} />
            {label}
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

  useEffect(() => setOpen(false), [pathname])

  if (loading) return <div className="p-8 text-slate-500 dark:text-slate-400">Loading…</div>
  if (!user) return <Navigate to="/" replace />
  if (user.role !== role) return <Navigate to={`/${user.role}/dashboard`} replace />

  return (
    <div className="flex min-h-screen">
      {/* Desktop / large tablet sidebar */}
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
            <span className="truncate text-sm text-slate-500 dark:text-slate-400">{ROLE_LABEL[role]}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            <ThemeToggle />
            <div className="hidden text-right text-sm leading-tight sm:block">
              <div className="font-medium text-slate-900 dark:text-slate-100">{user.full_name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{user.email}</div>
            </div>
            <button
              onClick={logout}
              className="flex items-center gap-1 rounded-md px-2 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 transition"
              aria-label="Sign out"
            >
              <LogOut size={16} /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4 sm:p-6 bg-slate-50/50 dark:bg-slate-950 transition-colors duration-200">
          <Outlet />
        </main>
      </div>
      <ChatWidget />
    </div>
  )
}
