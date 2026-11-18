import { AlertCircle, Calendar, ClipboardCheck, Users } from 'lucide-react'
import { Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { BarChart, DonutChart, HBars, Stat } from '@/components/charts'
import { PageHeader } from '@/components/common'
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

export function SupervisorHome() {
  const { data, error, loading, reload } = useApi<A>('/api/supervisor/analytics')
  if (loading) return <LoadingRows />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  const obj = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => ({ label: label(k), value: v }))

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" hint="Supervision overview for students currently assigned to you." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat title="Assigned Students" value={data.students} icon={<Users size={20} />} tone="blue" />
        <Stat title="Awaiting My Review" value={data.to_review} icon={<ClipboardCheck size={20} />} tone="amber" />
        <Stat title="Upcoming Meetings" value={data.upcoming_meetings} icon={<Calendar size={20} />} tone="purple" />
        <Stat title="Open Student Issues" value={data.open_issues} icon={<AlertCircle size={20} />} tone="rose" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <DonutChart
          title="Placement Status of Assigned Students"
          data={[
            { label: 'Placed (verified)', value: data.placement.placed, color: '#16a34a' },
            { label: 'Officially approved', value: data.placement.approved, color: '#10b981' },
            { label: 'Pending verification', value: data.placement.pending_verification, color: '#f59e0b' },
            { label: 'Unplaced', value: data.placement.unplaced, color: '#64748b' },
          ]}
        />
        <HBars title="Weekly Logs by Status" data={obj(data.logs_by_status)} />
        <BarChart
          title="Weekly Log Submissions"
          hint="Submitted plus reviewed logs"
          data={data.log_submissions_by_week.map((w) => ({ label: `W${w.week}`, value: w.submitted + w.reviewed }))}
        />
        <BarChart
          title="Final Result Distribution (%)"
          hint={`${data.result_histogram.complete} complete, ${data.result_histogram.incomplete} incomplete`}
          data={data.result_histogram.bins.map((b) => ({ label: b.label, value: b.count }))}
        />
      </div>
      <Card className="p-4 text-sm">
        <h3 className="mb-1 font-semibold text-slate-900 dark:text-slate-100">Progress Reports Summary</h3>
        <p className="text-slate-600 dark:text-slate-300">
          {Object.entries(data.reports_by_status)
            .map(([k, v]) => `${label(k)}: ${v}`)
            .join(' · ') || 'None submitted yet.'}
        </p>
      </Card>
    </div>
  )
}
