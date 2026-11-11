import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { BarChart, HBars, Stat } from '@/components/charts'
import { PageHeader } from '@/components/common'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'

export interface Analytics {
  placement: { total: number; unplaced: number; pending_verification: number; placed: number; approved: number; placed_total: number; placement_rate_pct: number | null }
  registration_stages: Record<string, number>; application_funnel: Record<string, number>; opportunities_by_status: Record<string, number>
  domain_demand: { domain: string; published: number }[]; applications_by_domain: { domain: string; applications: number }[]
  top_organisations: { organisation: string; placed: number }[]; supervisor_workload: { supervisor: string; students: number }[]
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
  const links: Record<string, string> = { placements_awaiting_verification: '../placement', applications_to_review: '../placement', logs_and_reports_to_review: '../reports', open_issues: '../reports', meetings_overdue: '../meetings', opportunities_pending_review: '../opportunities' }
  return (
    <div className="space-y-6">
      <PageHeader title="Coordinator Dashboard" hint="Live counts from the database. Pending or rejected offers are never counted as placed." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat title="Registered students" value={p.total} /><Stat title="Without verified placement" value={p.unplaced} />
        <Stat title="Pending verification" value={p.pending_verification} /><Stat title="Placed (verified)" value={p.placed_total} hint={p.placement_rate_pct === null ? undefined : `${p.placement_rate_pct}% of students`} />
        <Stat title="Unassigned to a supervisor" value={data.unassigned_students} />
      </div>
      <Card className="p-4"><h3 className="mb-2 text-sm font-semibold">Needs attention</h3>
        <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">{Object.entries(data.attention).map(([k, v]) => (
          <li key={k} className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 dark:bg-slate-800"><span>{label(k)}</span><Link className={`font-bold ${v > 0 ? 'text-amber-700 dark:text-amber-300' : ''}`} to={links[k] ?? '.'}>{v}</Link></li>))}</ul></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <HBars title="Placement status" data={[{ label: 'Without verified placement', value: p.unplaced }, { label: 'Pending verification', value: p.pending_verification }, { label: 'Placed (verified)', value: p.placed }, { label: 'Officially approved', value: p.approved }]} />
        <HBars title="Application funnel" data={toBars(data.application_funnel)} />
        <HBars title="Published opportunities by domain" data={data.domain_demand.map((d) => ({ label: d.domain, value: d.published }))} />
        <HBars title="Applications by domain" data={data.applications_by_domain.map((d) => ({ label: d.domain, value: d.applications }))} />
        <BarChart title="Final result distribution (%)" hint={`${data.result_histogram.complete} complete, ${data.result_histogram.incomplete} incomplete`} data={data.result_histogram.bins.map((b) => ({ label: b.label, value: b.count }))} />
        <BarChart title="Weekly log submissions" data={data.log_submissions_by_week.map((w) => ({ label: `W${w.week}`, value: w.submitted + w.reviewed }))} />
        <HBars title="Supervisor workload" data={data.supervisor_workload.map((s) => ({ label: s.supervisor, value: s.students }))} />
        <HBars title="Top hosting organisations" hint="Verified placements" data={data.top_organisations.map((o) => ({ label: o.organisation, value: o.placed }))} />
      </div>
    </div>
  )
}
