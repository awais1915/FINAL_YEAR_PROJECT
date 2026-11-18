import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Bell,
  Briefcase,
  Calendar,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  Zap,
} from 'lucide-react'
import { Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { DonutChart, LineChart, Stat } from '@/components/charts'
import { PageHeader, Pill } from '@/components/common'
import { fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'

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
  recent_activity?: { id: number; kind: string; title: string; body: string | null; created_at: string }[]
}

const TODAY_LABEL = new Date().toLocaleDateString(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

export function StudentHome() {
  const { data, error, loading, reload } = useApi<Summary>('/api/student/summary')
  if (loading) return <LoadingRows />
  if (error || !data) return <ErrorBox message={error ?? 'Dashboard unavailable'} onRetry={reload} />

  const apps = Object.entries(data.applications).map(([k, v]) => ({
    label: label(k),
    value: v,
    color:
      k.includes('accept') || k === 'verified'
        ? '#16a34a'
        : k.includes('reject') || k.includes('decline') || k === 'withdrawn'
          ? '#e11d48'
          : k.includes('offer') || k.includes('pending')
            ? '#f59e0b'
            : '#1d4ed8',
  }))
  const totalApps = apps.reduce((s, a) => s + a.value, 0)
  const weeklySeries = (data.weekly_hours ?? []).map((w) => ({ label: w.label, value: w.value }))
  const recent = data.recent_activity ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        hint="Here is what is happening with your internship placement journey."
        action={
          <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <Calendar size={14} className="text-slate-400" />
            {TODAY_LABEL}
          </span>
        }
      />

      {/* Top 4 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          title="Applications"
          value={totalApps}
          hint="Submitted through portal"
          icon={<Briefcase size={20} />}
          tone="blue"
        />
        <Stat
          title="Offers"
          value={data.offers_total ?? data.pending_offers}
          hint={data.pending_offers > 0 ? `${data.pending_offers} awaiting your decision` : 'No pending decisions'}
          icon={<FileCheck2 size={20} />}
          tone="green"
        />
        <Stat
          title="Meetings"
          value={data.meetings_count ?? (data.next_meeting ? 1 : 0)}
          hint={data.next_meeting ? `Next: ${fmtDateTime(data.next_meeting.scheduled_at)}` : 'No upcoming meeting'}
          icon={<Calendar size={20} />}
          tone="purple"
        />
        <Card className="flex items-start gap-3.5 p-4">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <CheckCircle2 size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Placement Status</p>
            <div className="mt-1.5">
              <Pill value={data.placement_state} />
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {data.placement_state === 'unplaced'
                ? 'No verified placement yet'
                : data.placement_state === 'pending_verification'
                  ? 'Awaiting Coordinator verification'
                  : 'Verified by Coordinator'}
            </p>
          </div>
        </Card>
      </div>

      {/* Middle Row: Progress Line Chart + Application Status Donut Chart */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <LineChart
            title="Your Progress (Weekly Logged Hours)"
            hint={`${data.logs_submitted} weekly logs submitted · ${data.tasks_submitted ?? 0} task submissions`}
            data={weeklySeries}
            unit="h"
          />
        </div>
        <DonutChart title="Application Status" data={apps} hint={`${totalApps} total`} />
      </div>

      {/* Bottom Row: Recent Activity + Next Steps */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Zap size={16} className="text-primary dark:text-blue-400" />
              Recent Activity
            </h3>
            <Link
              to="../notifications"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline dark:text-blue-400"
            >
              View All ({data.unread_notifications} unread) <ArrowRight size={13} />
            </Link>
          </div>

          {recent.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No recent activity notifications yet.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {recent.slice(0, 4).map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <Bell size={13} />
                    </span>
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">{item.title}</p>
                      {item.body && <p className="text-xs text-slate-500 dark:text-slate-400">{item.body}</p>}
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-slate-400">{fmtDateTime(item.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col justify-between p-5 text-sm">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Next Steps &amp; Actions</h3>
            <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              {data.next_meeting ? (
                <p>
                  Next meeting: <strong className="text-slate-900 dark:text-white">{data.next_meeting.title}</strong> on{' '}
                  {fmtDateTime(data.next_meeting.scheduled_at)}.
                </p>
              ) : (
                <p>No upcoming meeting scheduled.</p>
              )}
              <p className="mt-1.5 flex items-center gap-1.5">
                <ClipboardList size={14} className="text-slate-400" />
                {data.logs_open
                  ? `${data.logs_submitted} weekly logs submitted.`
                  : 'Weekly logs open after your placement is verified.'}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <Link
              to="../internships"
              className="inline-flex items-center justify-between rounded-md bg-primary px-3.5 py-2 text-xs font-medium text-white transition hover:bg-primary/90"
            >
              <span>Explore Internships</span>
              <ArrowRight size={14} />
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="../profile"
                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-center text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Profile &amp; CV
              </Link>
              <Link
                to="../resources"
                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-center text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Explore Resources
              </Link>
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
