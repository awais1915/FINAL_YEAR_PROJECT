import { Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { BarChart, HBars, Stat } from '@/components/charts'
import { PageHeader } from '@/components/common'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'

interface A {
  students: number; to_review: number; open_issues: number; upcoming_meetings: number
  placement: { unplaced: number; pending_verification: number; placed: number; approved: number }
  logs_by_status: Record<string, number>; reports_by_status: Record<string, number>
  log_submissions_by_week: { week: number; draft: number; submitted: number; reviewed: number; returned: number }[]
  result_histogram: { bins: { label: string; count: number }[]; complete: number; incomplete: number }
}

export function SupervisorHome() {
  const { data, error, loading, reload } = useApi<A>('/api/supervisor/analytics')
  if (loading) return <LoadingRows />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  const obj = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => ({ label: label(k), value: v }))
  return (
    <div className="space-y-6">
      <PageHeader title="Supervisor Dashboard" hint="Only students assigned to you are included." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat title="Assigned students" value={data.students} /><Stat title="Waiting for my review" value={data.to_review} />
        <Stat title="Upcoming meetings" value={data.upcoming_meetings} /><Stat title="Open issues" value={data.open_issues} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <HBars title="Placement status of my students" data={[{ label: 'Without verified placement', value: data.placement.unplaced }, { label: 'Pending verification', value: data.placement.pending_verification }, { label: 'Placed (verified)', value: data.placement.placed }, { label: 'Officially approved', value: data.placement.approved }]} />
        <HBars title="Weekly logs by status" data={obj(data.logs_by_status)} />
        <BarChart title="Log submissions by week" hint="Submitted plus reviewed logs" data={data.log_submissions_by_week.map((w) => ({ label: `W${w.week}`, value: w.submitted + w.reviewed }))} />
        <BarChart title="Final result distribution (%)" hint={`${data.result_histogram.complete} complete, ${data.result_histogram.incomplete} incomplete`} data={data.result_histogram.bins.map((b) => ({ label: b.label, value: b.count }))} />
      </div>
      <Card className="p-4 text-sm"><h3 className="mb-1 font-semibold">Progress reports</h3><p>{Object.entries(data.reports_by_status).map(([k, v]) => `${label(k)}: ${v}`).join(' · ') || 'None submitted yet.'}</p></Card>
    </div>
  )
}
