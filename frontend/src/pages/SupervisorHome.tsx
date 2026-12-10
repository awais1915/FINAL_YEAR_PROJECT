import { Link } from 'react-router-dom'
import { CalendarDays, CheckCircle2, ClipboardCheck, FileText, Plus, ShieldAlert, Users } from 'lucide-react'
import { ErrorBox } from '@/components/States'
import { BarChart, DonutChart } from '@/components/charts'
import {
  DashboardHeader,
  DashboardSkeleton,
  KpiCard,
  Panel,
  Reveal,
  StatusPill,
  StatusTile,
  pct,
} from '@/components/dashboard'
import { useAuth } from '@/lib/auth'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'

interface A {
  students: number
  to_review: number
  open_issues: number
  upcoming_meetings: number
  placement: { unplaced: number; pending_verification: number; placed: number; approved: number }
  logs_by_status: Record<string, number>
  reports_by_status: Record<string, number>
  log_submissions_by_week: { week: number; draft: number; submitted: number; reviewed: number; returned: number }[]
  result_histogram: { bins: { label: string; count: number }[]; complete: number; incomplete: number }
}

/** Weekly-log statuses stored by the backend, in the order a supervisor cares about them. */
const LOG_TILES: { key: string; title: string; tone: 'amber' | 'green' | 'rose' | 'slate'; to?: string }[] = [
  { key: 'submitted', title: 'Pending My Review', tone: 'amber', to: '../progress?tab=queue' },
  { key: 'reviewed', title: 'Reviewed', tone: 'green' },
  { key: 'returned', title: 'Returned for Changes', tone: 'rose' },
  { key: 'draft', title: 'Drafts (not submitted)', tone: 'slate' },
]

export function SupervisorHome() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<A>('/api/supervisor/analytics')
  if (loading && !data) return <DashboardSkeleton kpis={4} />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />

  const totalLogs = Object.values(data.logs_by_status).reduce((s, v) => s + v, 0)
  const reports = Object.entries(data.reports_by_status)
  const reportsPending = data.reports_by_status.submitted ?? 0
  const logsPending = data.logs_by_status.submitted ?? 0

  return (
    <div className="space-y-5">
      <Reveal i={0}>
        <DashboardHeader
          title="Dashboard"
          subtitle={
            <>
              Welcome back, <span className="font-medium text-slate-700 dark:text-slate-200">{user?.full_name}</span> · Supervision overview
              for students currently assigned to you.
            </>
          }
          action={
            <Link
              to="../meetings?schedule=1"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white shadow-sm transition hover:bg-primary/90"
            >
              <Plus size={16} /> Schedule Meeting
            </Link>
          }
        />
      </Reveal>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Reveal i={1}>
          <KpiCard
            title="Assigned Students"
            value={data.students}
            icon={<Users size={20} />}
            tone="blue"
            footnote="Active trainees under your supervision"
            to="../students"
          />
        </Reveal>
        <Reveal i={2}>
          <KpiCard
            title="Awaiting My Review"
            value={data.to_review}
            icon={<ClipboardCheck size={20} />}
            tone="amber"
            pill={
              data.to_review > 0 ? (
                <StatusPill tone="amber">Review now</StatusPill>
              ) : (
                <StatusPill tone="green" icon={<CheckCircle2 size={12} />}>All caught up</StatusPill>
              )
            }
            footnote={`${logsPending} ${logsPending === 1 ? 'log' : 'logs'} · ${reportsPending} ${reportsPending === 1 ? 'report' : 'reports'} pending`}
            to="../progress?tab=queue"
          />
        </Reveal>
        <Reveal i={3}>
          <KpiCard
            title="Upcoming Meetings"
            value={data.upcoming_meetings}
            icon={<CalendarDays size={20} />}
            tone="purple"
            footnote={data.upcoming_meetings > 0 ? 'Scheduled from now on' : 'No meetings scheduled'}
            to="../meetings?tab=upcoming"
          />
        </Reveal>
        <Reveal i={4}>
          <KpiCard
            title="Open Student Issues"
            value={data.open_issues}
            icon={<ShieldAlert size={20} />}
            tone={data.open_issues > 0 ? 'rose' : 'green'}
            pill={
              data.open_issues > 0 ? (
                <StatusPill tone="rose">{data.open_issues} need a response</StatusPill>
              ) : (
                <StatusPill tone="green">0 active issues</StatusPill>
              )
            }
            to="../support"
          />
        </Reveal>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Reveal i={5}>
          <Panel title="Placement Status of Assigned Students" to="../students" linkText="View student list">
            <DonutChart
              bare
              title="Placement status of assigned students"
              centerLabel="Students"
              showPercent
              data={[
                { label: 'Placed (verified)', value: data.placement.placed, color: '#10b981', to: '../placements?status=verified' },
                { label: 'Officially approved', value: data.placement.approved, color: '#2563eb', to: '../placements?status=officially_approved' },
                { label: 'Pending verification', value: data.placement.pending_verification, color: '#f59e0b', to: '../placements?status=offer_uploaded' },
                { label: 'Unplaced', value: data.placement.unplaced, color: '#94a3b8' },
              ]}
            />
          </Panel>
        </Reveal>
        <Reveal i={6}>
          <Panel title="Weekly Logs by Status" hint={`${totalLogs} logs in total`} to="../progress?tab=queue" linkText="Review queue">
            <div className="grid gap-3 sm:grid-cols-2">
              {LOG_TILES.map((t) => {
                const v = data.logs_by_status[t.key] ?? 0
                return (
                  <StatusTile
                    key={t.key}
                    title={t.title}
                    value={v}
                    tone={t.tone}
                    active={t.key === 'submitted' && v > 0}
                    meter={{ pct: pct(v, totalLogs), label: `${t.title}: share of all logs` }}
                    to={t.to}
                  />
                )
              })}
            </div>
          </Panel>
        </Reveal>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Reveal i={7}>
          <Panel title="Weekly Log Submissions" hint="Submitted + reviewed, per week">
            <BarChart
              bare
              title="Weekly log submissions"
              color="#14b8a6"
              emptyText="No weekly logs submitted yet"
              data={data.log_submissions_by_week.map((w) => ({ label: `W${w.week}`, value: w.submitted + w.reviewed }))}
            />
          </Panel>
        </Reveal>
        <Reveal i={8}>
          <Panel
            title="Final Result Distribution (%)"
            hint={`${data.result_histogram.complete} complete · ${data.result_histogram.incomplete} incomplete`}
            to="../evaluation"
            linkText="Evaluation"
          >
            <BarChart
              bare
              title="Final result distribution (%)"
              color="#6366f1"
              emptyText="No complete results yet"
              data={data.result_histogram.bins.map((b) => ({ label: b.label, value: b.count }))}
            />
          </Panel>
        </Reveal>
      </div>

      <Reveal i={9}>
        <Panel
          title="Progress Reports Summary"
          icon={<FileText size={17} className="text-primary dark:text-blue-400" />}
          to="../progress?tab=queue"
          linkText="Open reports"
        >
          {reports.length === 0 ? (
            <div className="flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50/50 px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
              <FileText size={18} className="shrink-0 text-primary dark:text-blue-400" />
              <span>
                <span className="font-semibold text-slate-800 dark:text-slate-100">None submitted yet</span> · progress reports from your{' '}
                {data.students} assigned {data.students === 1 ? 'student' : 'students'} will appear here.
              </span>
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {reports.map(([k, v]) => (
                <li key={k} className="rounded-xl border border-slate-200/80 px-4 py-3 dark:border-slate-800">
                  <p className="text-sm capitalize text-slate-500 dark:text-slate-400">{label(k)}</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{v}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </Reveal>
    </div>
  )
}
