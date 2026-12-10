import { Bell, ChevronDown, KeyRound, LogOut, Maximize2, Menu, UserCircle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { NAV, ROLE_LABEL } from '@/lib/nav'
import type { Role } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { cn } from '@/lib/utils'
import { Avatar, useStudentPhoto } from '@/components/Avatar'
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog'
import { ChatWidget } from '@/components/ChatWidget'
import { RightPanel } from '@/components/RightPanel'
import { ThemeToggle } from '@/components/ThemeToggle'

export const NOTIFICATIONS_CHANGED_EVENT = 'ips:notifications-changed'

function SidebarContent({ role, onNavigate }: { role: Role; onNavigate?: () => void }) {
  return (
    <>
      <div className="flex shrink-0 items-center gap-3 border-b border-white/10 p-5">
        <img src="/cust-logo.png" alt="CUST" className="h-9 w-9 rounded-full bg-white p-0.5" />
        <div>
          <div className="text-sm font-semibold leading-tight text-white">Internship Placement</div>
          <div className="text-[11px] text-slate-300">University Portal</div>
        </div>
      </div>
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3 [scrollbar-width:thin]" aria-label="Main">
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
      <div className="m-3 shrink-0 rounded-xl bg-white/10 p-3 text-[11px] leading-snug text-slate-300">
        <div className="font-semibold text-white">{ROLE_LABEL[role]}</div>
        Capital University of Science &amp; Technology
      </div>
    </>
  )
}

function UserMenu({
  role,
  userId,
  name,
  email,
  onLogout,
}: {
  role: Role
  userId: number
  name: string
  email: string
  onLogout: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const photo = useStudentPhoto(role === 'student' ? userId : null)

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const go = (path: string) => {
    setMenuOpen(false)
    navigate(path)
  }
  const itemCls =
    'flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800'

  return (
    <div ref={ref} className="relative ml-1">
      <button
        onClick={() => setMenuOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label="Account menu"
        className="flex items-center gap-2 rounded-full bg-slate-100 py-1 pl-1 pr-2 transition hover:bg-slate-200 sm:pr-3 dark:bg-slate-800 dark:hover:bg-slate-700"
      >
        <Avatar name={name} src={photo} size={32} />
        <div className="hidden text-left leading-tight sm:block">
          <div className="max-w-[10rem] truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{name}</div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">{ROLE_LABEL[role]}</div>
        </div>
        <ChevronDown size={14} className={cn('hidden text-slate-500 transition sm:block', menuOpen && 'rotate-180')} />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <Avatar name={name} src={photo} size={40} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{name}</div>
              <div className="truncate text-xs text-slate-500">{email}</div>
            </div>
          </div>
          <div className="py-1">
            {role === 'student' && (
              <button role="menuitem" className={itemCls} onClick={() => go('/student/profile')}>
                <UserCircle size={16} /> Profile
              </button>
            )}
            <button
              role="menuitem"
              className={itemCls}
              onClick={() => {
                setMenuOpen(false)
                setPwOpen(true)
              }}
            >
              <KeyRound size={16} /> Change Password
            </button>
            <button role="menuitem" className={itemCls} onClick={() => go(`/${role}/notifications`)}>
              <Bell size={16} /> Notifications
            </button>
          </div>
          <div className="border-t border-slate-100 py-1 dark:border-slate-800">
            <button
              role="menuitem"
              className={cn(itemCls, 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40')}
              onClick={() => {
                setMenuOpen(false)
                onLogout()
              }}
            >
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      )}
      <ChangePasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} />
    </div>
  )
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
    // lock page scroll behind the mobile navigation drawer
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [open])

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
      {/* Sticky: stays in place while the page scrolls; its own menu scrolls independently if it is taller than the screen. */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col self-start bg-navy text-slate-200 dark:border-r dark:border-slate-800 dark:bg-slate-950 lg:flex">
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
            <UserMenu
              role={role}
              userId={user.id}
              name={user.full_name}
              email={user.email}
              onLogout={logout}
            />
          </div>
        </header>
        <div className="flex min-w-0 flex-1 gap-6 p-4 sm:p-5 xl:p-6">
          <main className="min-w-0 flex-1">
            {/* Keyed by route so the entrance animation replays on every page change (see .ips-page in index.css). */}
            <div key={pathname} className="ips-page">
              <Outlet />
            </div>
          </main>
          {showPanel && <RightPanel role={role} />}
        </div>
      </div>
      {!pathname.endsWith('/assistant') && <ChatWidget />}
    </div>
  )
}
