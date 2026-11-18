import { Link } from 'react-router-dom'
import { AlertCircle, CheckCircle2, Clock, GraduationCap, UserCheck } from 'lucide-react'
import { Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { BarChart, DonutChart, HBars, Stat } from '@/components/charts'
import { PageHeader } from '@/components/common'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'

export interface Analytics {
  placement: {
    total: number
    unplaced: number
    pending_verification: number
    placed: number
    approved: number
    placed_total: number
    placement_rate_pct: number | null
  }
  registration_stages: Record<string, number>
  application_funnel: Record<string, number>
  opportunities_by_status: Record<string, number>
  domain_demand: { domain: string; published: number }[]
  applications_by_domain: { domain: string; applications: number }[]
  top_organisations: { organisation: string; placed: number }[]
  supervisor_workload: { supervisor: string; students: number }[]
  unassigned_students: number
  result_histogram: { bins: { label: string; count: number }[]; complete: number; incomplete: number }
  log_submissions_by_week: { week: number; submitted: number; reviewed: number }[]
  attention: Record<string, number>
}

export const toBars = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => ({ label: label(k), value: v }))

export function CoordinatorHome() {
  const { data, error, loading, reload } = useApi<Analytics>('/api/coordinator/analytics')
  if (loading) return <LoadingRows />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  const p = data.placement
  const links: Record<string, string> = {
    placements_awaiting_verification: '../placement',
    applications_to_review: '../placement',
    logs_and_reports_to_review: '../reports',
    open_issues: '../reports',
    meetings_overdue: '../meetings',
    opportunities_pending_review: '../opportunities',
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        hint="Department-wide internship placement statistics from the live database."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat title="Registered Students" value={p.total} icon={<GraduationCap size={20} />} tone="blue" />
        <Stat title="Without Placement" value={p.unplaced} icon={<AlertCircle size={20} />} tone="rose" />
        <Stat title="Pending Verification" value={p.pending_verification} icon={<Clock size={20} />} tone="amber" />
        <Stat
          title="Placed (Verified)"
          value={p.placed_total}
          hint={p.placement_rate_pct === null ? undefined : `${p.placement_rate_pct}% placement rate`}
          icon={<CheckCircle2 size={20} />}
          tone="green"
        />
        <Stat title="Unassigned Supervisor" value={data.unassigned_students} icon={<UserCheck size={20} />} tone="purple" />
      </div>

      <Card className="p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">Action Queue (Needs Attention)</h3>
        <ul className="grid gap-2.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(data.attention).map(([k, v]) => (
            <li
              key={k}
              className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 capitalize dark:border-slate-800 dark:bg-slate-800/50"
            >
              <span className="text-slate-700 dark:text-slate-300">{label(k)}</span>
              <Link
                className={`font-bold ${v > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500'}`}
                to={links[k] ?? '.'}
              >
                {v}
              </Link>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <DonutChart
          title="Placement Breakdown"
          data={[
            { label: 'Placed (verified)', value: p.placed, color: '#16a34a' },
            { label: 'Officially approved', value: p.approved, color: '#10b981' },
            { label: 'Pending verification', value: p.pending_verification, color: '#f59e0b' },
            { label: 'Without placement', value: p.unplaced, color: '#64748b' },
          ]}
        />
        <HBars title="Application Funnel" data={toBars(data.application_funnel)} />
        <HBars
          title="Published Opportunities by Domain"
          data={data.domain_demand.map((d) => ({ label: d.domain, value: d.published }))}
        />
        <HBars
          title="Applications by Domain"
          data={data.applications_by_domain.map((d) => ({ label: d.domain, value: d.applications }))}
        />
        <BarChart
          title="Final Result Distribution (%)"
          hint={`${data.result_histogram.complete} complete, ${data.result_histogram.incomplete} incomplete`}
          data={data.result_histogram.bins.map((b) => ({ label: b.label, value: b.count }))}
        />
        <BarChart
          title="Weekly Log Submissions"
          data={data.log_submissions_by_week.map((w) => ({ label: `W${w.week}`, value: w.submitted + w.reviewed }))}
        />
        <HBars
          title="Supervisor Workload"
          data={data.supervisor_workload.map((s) => ({ label: s.supervisor, value: s.students }))}
        />
        <HBars
          title="Top Hosting Organisations"
          hint="Verified placements"
          data={data.top_organisations.map((o) => ({ label: o.organisation, value: o.placed }))}
        />
      </div>
    </div>
  )
}
