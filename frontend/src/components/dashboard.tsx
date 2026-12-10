import type { CSSProperties, ReactNode } from 'react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

/**
 * Shared dashboard building blocks for the Student, Supervisor and Coordinator dashboards.
 * Every value shown comes from the caller (API data); nothing here invents numbers.
 */

export type Tone = 'blue' | 'green' | 'amber' | 'rose' | 'purple' | 'teal' | 'slate'

const TONE: Record<Tone, { chip: string; value: string; pill: string; bar: string }> = {
  blue: {
    chip: 'bg-blue-50 text-blue-600 ring-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-900/60',
    value: 'text-blue-700 dark:text-blue-300',
    pill: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
    bar: '#2563eb',
  },
  green: {
    chip: 'bg-emerald-50 text-emerald-600 ring-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900/60',
    value: 'text-emerald-700 dark:text-emerald-300',
    pill: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    bar: '#10b981',
  },
  amber: {
    chip: 'bg-amber-50 text-amber-600 ring-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-900/60',
    value: 'text-amber-700 dark:text-amber-300',
    pill: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    bar: '#f59e0b',
  },
  rose: {
    chip: 'bg-rose-50 text-rose-600 ring-rose-100 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-900/60',
    value: 'text-rose-600 dark:text-rose-300',
    pill: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
    bar: '#f43f5e',
  },
  purple: {
    chip: 'bg-violet-50 text-violet-600 ring-violet-100 dark:bg-violet-950/60 dark:text-violet-300 dark:ring-violet-900/60',
    value: 'text-violet-700 dark:text-violet-300',
    pill: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
    bar: '#8b5cf6',
  },
  teal: {
    chip: 'bg-teal-50 text-teal-600 ring-teal-100 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-900/60',
    value: 'text-teal-700 dark:text-teal-300',
    pill: 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
    bar: '#14b8a6',
  },
  slate: {
    chip: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
    value: 'text-slate-800 dark:text-slate-100',
    pill: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    bar: '#64748b',
  },
}

export const toneColor = (t: Tone) => TONE[t].bar

/** Staggered top-to-bottom entrance. Runs once on mount (CSS animation), never on re-render. */
export function Reveal({ i = 0, className, children }: { i?: number; className?: string; children: ReactNode }) {
  return (
    <div className={cn('ips-enter', className)} style={{ '--i': i } as CSSProperties}>
      {children}
    </div>
  )
}

export function StatusPill({ tone = 'slate', icon, children }: { tone?: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium', TONE[tone].pill)}>
      {icon}
      <span className="truncate">{children}</span>
    </span>
  )
}

/** Small progress ring for a real percentage (0-100). */
export function ProgressRing({ pct, tone = 'blue', size = 44, label }: { pct: number; tone?: Tone; size?: number; label: string }) {
  const p = Math.max(0, Math.min(100, pct))
  const r = 16
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} role="img" aria-label={label} className="shrink-0 -rotate-90">
      <circle cx="20" cy="20" r={r} fill="none" strokeWidth="4" stroke="currentColor" className="text-slate-100 dark:text-slate-800" />
      <circle
        cx="20"
        cy="20"
        r={r}
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        stroke={TONE[tone].bar}
        strokeDasharray={`${(p / 100) * c} ${c}`}
        className="ips-ring"
      />
    </svg>
  )
}

/** Thin horizontal meter for a real share (0-100). */
export function Meter({ pct, tone = 'blue', label }: { pct: number; tone?: Tone; label: string }) {
  const p = Math.max(0, Math.min(100, pct))
  return (
    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800" role="meter" aria-label={label} aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <div className="ips-grow-x h-1.5 rounded-full" style={{ width: `${p}%`, background: TONE[tone].bar }} />
    </div>
  )
}

/** Wraps content in a router link when `to` is set, otherwise renders it as plain information. */
function MaybeLink({ to, label, className, children }: { to?: string; label: string; className: string; children: ReactNode }) {
  if (!to) return <div className={className}>{children}</div>
  return (
    <Link to={to} aria-label={label} className={cn(className, 'group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60')}>
      {children}
    </Link>
  )
}

/**
 * KPI card: title, icon chip, big value, status pill and an optional real visual (ring/meter).
 * Clickable only when it has a meaningful destination (`to`).
 */
export function KpiCard({
  title,
  value,
  suffix,
  icon,
  tone = 'blue',
  pill,
  footnote,
  visual,
  to,
}: {
  title: string
  value: ReactNode
  suffix?: ReactNode
  icon: ReactNode
  tone?: Tone
  pill?: ReactNode
  footnote?: ReactNode
  visual?: ReactNode
  to?: string
}) {
  return (
    <MaybeLink to={to} label={`${title}: ${typeof value === 'number' || typeof value === 'string' ? value : ''}. Open details`} className="block h-full rounded-2xl">
      <Card
        className={cn(
          'relative flex h-full flex-col p-4 sm:p-5',
          to && 'transition duration-200 group-hover:-translate-y-0.5 group-hover:border-blue-200 group-hover:shadow-[0_8px_24px_rgba(30,58,138,0.12)] dark:group-hover:border-slate-700',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-medium leading-snug text-slate-600 dark:text-slate-300">{title}</p>
          <span className={cn('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1', TONE[tone].chip)}>{icon}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <span className={cn('text-3xl font-bold tracking-tight tabular-nums', TONE[tone].value)}>{value}</span>
          {suffix && <span className="text-sm text-slate-500 dark:text-slate-400">{suffix}</span>}
        </div>
        <div className="mt-auto flex items-end justify-between gap-3 pt-3">
          <div className="min-w-0 space-y-1">
            {pill}
            {footnote && <p className="text-xs text-slate-500 dark:text-slate-400">{footnote}</p>}
          </div>
          {visual}
        </div>
        {to && (
          <ArrowUpRight
            size={15}
            aria-hidden
            className="absolute bottom-3 right-3 text-slate-300 opacity-0 transition group-hover:opacity-100 dark:text-slate-600"
          />
        )}
      </Card>
    </MaybeLink>
  )
}

/** Section container with a title, optional hint and optional "view" link. */
export function Panel({
  title,
  hint,
  icon,
  to,
  linkText = 'View all',
  className,
  children,
}: {
  title: string
  hint?: ReactNode
  icon?: ReactNode
  to?: string
  linkText?: string
  className?: string
  children: ReactNode
}) {
  return (
    <Card className={cn('flex h-full flex-col p-4 sm:p-5', className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
          {icon}
          {title}
        </h3>
        <div className="flex items-center gap-3">
          {hint && <span className="text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
          {to && (
            <Link to={to} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline dark:text-blue-400">
              {linkText} <ArrowRight size={14} />
            </Link>
          )}
        </div>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </Card>
  )
}

/** Compact status tile used inside panels (action queue, log status). */
export function StatusTile({
  title,
  value,
  tone = 'slate',
  pill,
  meter,
  to,
  active,
}: {
  title: string
  value: number
  tone?: Tone
  pill?: ReactNode
  meter?: { pct: number; label: string }
  to?: string
  active?: boolean
}) {
  return (
    <MaybeLink to={to} label={`${title}: ${value}. Open`} className="block h-full rounded-xl">
      <div
        className={cn(
          'flex h-full flex-col gap-2 rounded-xl border bg-white p-4 dark:bg-slate-900',
          active ? 'border-blue-300 ring-1 ring-blue-200 dark:border-blue-800 dark:ring-blue-900' : 'border-slate-200/80 dark:border-slate-800',
          to && 'transition group-hover:border-blue-300 group-hover:bg-blue-50/40 dark:group-hover:border-slate-600 dark:group-hover:bg-slate-800/60',
        )}
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">{title}</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('text-2xl font-bold tabular-nums', value > 0 ? TONE[tone].value : 'text-slate-700 dark:text-slate-200')}>{value}</span>
          {pill}
        </div>
        {meter && <Meter pct={meter.pct} tone={tone} label={meter.label} />}
      </div>
    </MaybeLink>
  )
}

/** Skeleton with the same rhythm as the dashboards so the page does not jump when data arrives. */
export function DashboardSkeleton({ kpis = 4 }: { kpis?: number }) {
  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-200/80 dark:bg-slate-800/80" />
      </div>
      <div className={cn('grid gap-4 sm:grid-cols-2', kpis >= 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-4')}>
        {Array.from({ length: kpis }, (_, i) => (
          <div key={i} className="h-36 animate-pulse rounded-2xl bg-slate-200/80 dark:bg-slate-800/80" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-72 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        <div className="h-72 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
      </div>
    </div>
  )
}

/** Dashboard page heading with greeting and an optional primary action. */
export function DashboardHeader({ title, subtitle, action }: { title: string; subtitle: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[1.7rem] dark:text-slate-100">{title}</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

export const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0)
export const pctText = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1).replace(/\.0$/, '')}%` : '0%')
