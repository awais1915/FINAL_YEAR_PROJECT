import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Bell,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  FileCheck2,
  Gauge,
  Search,
  Star,
  UserCircle,
} from 'lucide-react'
import { ErrorBox } from '@/components/States'
import { DonutChart } from '@/components/charts'
import { DashboardHeader, DashboardSkeleton, KpiCard, Meter, Panel, ProgressRing, Reveal, StatusPill, type Tone } from '@/components/dashboard'
import { fmtDate, fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { cn } from '@/lib/utils'

interface NextAction {
  kind: 'offer' | 'log' | 'resubmit' | 'meeting' | 'profile' | 'apply'
  tone: 'green' | 'amber' | 'blue'
  title: string
  meta: string[]
  due: string | null
  status: string | null
  action: string
  to: string
}
interface Summary {
  name: string
  placement_state: string
  applications: Record<string, number>
  pending_offers: number
  offers_total?: number
  meetings_count?: number
  tasks_submitted?: number
  next_meeting: { id: number; title: string; scheduled_at: string; link: string | null } | null
  logs_submitted: number
  logs_open: boolean
  unread_notifications: number
  weekly_hours?: { label: string; value: number; status: string }[]
  next_actions?: NextAction[]
}

const TODAY_LABEL = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

const PLACEMENT: Record<string, { tone: Tone; text: string; pill: string; to: string; pct: number }> = {
  unplaced: { tone: 'slate', pill: 'Not placed yet', text: 'Apply or submit a self-found internship', to: '../internships', pct: 0 },
  pending_verification: { tone: 'amber', pill: 'Pending verification', text: 'Awaiting your supervisor', to: '../offers', pct: 50 },
  placed: { tone: 'green', pill: 'Placed', text: 'Verified by your supervisor', to: '../logs?tab=weekly', pct: 100 },
  approved: { tone: 'green', pill: 'Officially approved', text: 'Approved by the Coordinator', to: '../logs?tab=weekly', pct: 100 },
}

const ACTION_ICON: Record<NextAction['kind'], typeof Bell> = {
  offer: CheckCircle2, log: CalendarDays, resubmit: CircleAlert, meeting: Bell, profile: UserCircle, apply: Search,
}
const ACTION_STYLE: Record<NextAction['tone'], { icon: string; button: string }> = {
  green: { icon: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-300', button: 'bg-success text-white hover:bg-green-700' },
  blue: { icon: 'bg-blue-50 text-primary dark:bg-blue-950/50 dark:text-blue-300', button: 'bg-primary text-white hover:bg-primary-dark' },
  amber: { icon: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300', button: 'border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200' },
}

const appColor = (k: string) =>
  k === 'offer_accepted' ? '#10b981'
    : k.includes('offer') || k === 'shortlisted' || k === 'interview_scheduled' ? '#14b8a6'
      : k === 'rejected' ? '#f43f5e'
        : k === 'withdrawn' || k === 'expired' ? '#94a3b8' : '#2563eb'

export function StudentHome() {
  const { data, error, loading, reload } = useApi<Summary>('/api/student/summary')
  if (loading && !data) return <DashboardSkeleton kpis={4} />
  if (error || !data) return <ErrorBox message={error ?? 'Dashboard unavailable'} onRetry={reload} />

  const apps = Object.entries(data.applications).map(([k, v]) => ({ label: label(k), value: v, color: appColor(k), to: `../applications?status=${k}` }))
  const totalApps = apps.reduce((s, a) => s + a.value, 0)
  const activeApps = Object.entries(data.applications).filter(([k]) => !['withdrawn', 'rejected', 'expired', 'offer_declined'].includes(k)).reduce((s, [, v]) => s + v, 0)
  const pl = PLACEMENT[data.placement_state] ?? { tone: 'slate' as Tone, pill: label(data.placement_state), text: '', to: '../offers', pct: 0 }
  const actions = data.next_actions ?? []
  const weeks = data.weekly_hours ?? []
  const last = [...weeks].reverse().find((w) => w.value > 0)
  const maxH = Math.max(1, ...weeks.map((w) => w.value))
  const slots = Array.from({ length: Math.max(8, weeks.length) }, (_, i) => weeks.find((w) => w.label === `W${i + 1}`) ?? { label: `W${i + 1}`, value: 0, status: 'none' })

  return (
    <div className="space-y-5">
      <Reveal i={0}>
        <DashboardHeader
          title="Dashboard"
          subtitle="Here is what is happening with your internship placement journey."
          action={
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              <CalendarDays size={14} className="text-slate-400" /> {TODAY_LABEL}
            </span>
          }
        />
      </Reveal>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Reveal i={1}>
          <KpiCard title="Applications" value={totalApps} icon={<Briefcase size={20} />} tone="blue" footnote={`${activeApps} active · submitted through the portal`}
            visual={totalApps > 0 ? <div className="w-20"><Meter pct={(activeApps / totalApps) * 100} tone="blue" label="Active share of applications" /></div> : undefined}
            to="../applications" />
        </Reveal>
        <Reveal i={2}>
          <KpiCard title="Offers" value={data.offers_total ?? data.pending_offers} icon={<FileCheck2 size={20} />} tone="green"
            pill={data.pending_offers > 0 ? <StatusPill tone="amber">{data.pending_offers} awaiting your decision</StatusPill> : <StatusPill tone="green">No pending decisions</StatusPill>}
            to="../offers" />
        </Reveal>
        <Reveal i={3}>
          <KpiCard title="Meetings" value={data.meetings_count ?? 0} icon={<CalendarDays size={20} />} tone="purple"
            pill={data.next_meeting ? <StatusPill tone="purple">Next: {fmtDateTime(data.next_meeting.scheduled_at)}</StatusPill> : <StatusPill>No upcoming meeting</StatusPill>}
            to="../meetings" />
        </Reveal>
        <Reveal i={4}>
          <KpiCard title="Placement Status" value={<span className="text-lg">{pl.pill}</span>} icon={<CheckCircle2 size={20} />} tone={pl.tone}
            footnote={pl.text} visual={<ProgressRing pct={pl.pct} tone={pl.tone === 'slate' ? 'blue' : pl.tone} size={40} label={`Placement progress ${pl.pct}%`} />} to={pl.to} />
        </Reveal>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Reveal i={5}>
          <section className="flex h-full flex-col rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900" aria-labelledby="next-steps">
            <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-white"><Star size={20} /></span>
              <div className="min-w-0">
                <h2 id="next-steps" className="text-base font-semibold text-slate-900 dark:text-slate-100">Priority Next Steps &amp; Immediate Actions</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {actions.length === 0 ? 'Nothing needs your attention right now' : `${actions.length} ${actions.length === 1 ? 'action' : 'actions'} pending · Keep your journey on track`}
                </p>
              </div>
            </header>
            <ul className="flex-1 divide-y divide-slate-100 px-5 dark:divide-slate-800">
              {actions.length === 0 && (
                <li className="flex items-center gap-3 py-6 text-sm text-slate-500"><CheckCircle2 className="text-emerald-500" size={18} /> You are up to date.</li>
              )}
              {actions.map((a, i) => {
                const Icon = ACTION_ICON[a.kind] ?? Bell
                const st = ACTION_STYLE[a.tone]
                return (
                  <li key={`${a.kind}-${i}`} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                    <span className={cn('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full', st.icon)}><Icon size={18} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{a.title}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500 dark:text-slate-400">
                        {a.meta.map((m, j) => <span key={m} className="flex items-center gap-2">{j > 0 && <span aria-hidden>·</span>}{m}</span>)}
                        {a.due && <span className="flex items-center gap-2"><span aria-hidden>·</span>{a.kind === 'meeting' ? fmtDateTime(a.due) : `Respond by ${fmtDate(a.due)}`}</span>}
                        {a.status && <StatusPill tone={a.kind === 'resubmit' ? 'rose' : 'amber'}>{a.status}</StatusPill>}
                      </p>
                    </div>
                    <Link to={`../${a.to}`} className={cn('inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium transition', st.button)}>
                      {a.action} <ArrowRight size={14} />
                    </Link>
                  </li>
                )
              })}
            </ul>
            <nav className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-4 dark:border-slate-800" aria-label="Quick links">
              <Link to="../internships" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary-dark">Explore Internships <ArrowRight size={14} /></Link>
              {[['../profile', 'Update Profile & CV'], ['../resources', 'Learning Resources'], ['../self-found', 'Self-Found Submission']].map(([to, t]) => (
                <Link key={to} to={to} className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">{t}</Link>
              ))}
            </nav>
          </section>
        </Reveal>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <Reveal i={6}>
            <Panel title="Your Progress (Weekly Logged Hours)" to="../logs?tab=weekly" linkText="Logs">
              <div className="flex items-center gap-3">
                <Gauge size={30} className="shrink-0 text-primary dark:text-blue-400" />
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{last ? `${last.value}h logged for ${last.label}` : 'No hours logged yet'}</p>
                  <p className="text-xs text-slate-500">{data.logs_submitted} weekly logs submitted · {data.tasks_submitted ?? 0} task submissions</p>
                </div>
              </div>
              <div className="mt-4 flex h-24 items-end justify-between gap-1.5" role="img" aria-label={`Hours per week: ${weeks.map((w) => `${w.label} ${w.value}h`).join(', ') || 'none'}`}>
                {slots.map((w) => (
                  <div key={w.label} className="flex flex-1 flex-col items-center gap-1">
                    <div className="flex h-16 w-full items-end">
                      <div className={cn('w-full rounded-md', w.value > 0 ? 'bg-primary' : 'bg-slate-100 dark:bg-slate-800')} style={{ height: `${w.value > 0 ? Math.max(12, (w.value / maxH) * 100) : 100}%` }} title={`${w.label}: ${w.value}h`} />
                    </div>
                    <span className="text-[11px] text-slate-500">{w.label}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </Reveal>
          <Reveal i={7}>
            <Panel title="Application Status" hint={`${totalApps} total`} to="../applications" linkText="All">
              {totalApps === 0 ? (
                <div className="py-4 text-center">
                  <p className="text-sm text-slate-500">You have not applied anywhere yet.</p>
                  <Link to="../internships" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline dark:text-blue-400">Discover internships <ArrowRight size={14} /></Link>
                </div>
              ) : <DonutChart bare title="Application status" centerLabel="Total" data={apps} />}
              {data.logs_open && <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400"><ClipboardList size={13} /> Verified placement active</p>}
            </Panel>
          </Reveal>
        </div>
      </div>
    </div>
  )
}
