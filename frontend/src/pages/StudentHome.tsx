import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { HBars, Stat } from '@/components/charts'
import { PageHeader, Pill } from '@/components/common'
import { fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'

interface Summary {
  name: string
  placement_state: string
  applications: Record<string, number>
  pending_offers: number
  next_meeting: { id: number; title: string; scheduled_at: string; link: string | null } | null
  logs_submitted: number
  logs_open: boolean
  unread_notifications: number
}

export function StudentHome() {
  const { data, error, loading, reload } = useApi<Summary>('/api/student/summary')
  if (loading) return <LoadingRows />
  if (error || !data) return <ErrorBox message={error ?? 'Dashboard unavailable'} onRetry={reload} />
  const apps = Object.entries(data.applications).map(([k, v]) => ({ label: label(k), value: v }))
  const totalApps = apps.reduce((s, a) => s + a.value, 0)

  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${data.name}`} hint="Your internship journey at a glance." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs font-medium uppercase text-slate-500">Placement status</p><div className="mt-2"><Pill value={data.placement_state} /></div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{data.placement_state === 'unplaced' ? 'No accepted and verified placement yet.' : data.placement_state === 'pending_verification' ? 'Waiting for the Coordinator to verify your offer.' : 'Verified by the Coordinator.'}</p></Card>
        <Stat title="Applications" value={totalApps} />
        <Stat title="Offers awaiting your decision" value={data.pending_offers} />
        <Stat title="Unread notifications" value={data.unread_notifications} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <HBars title="My applications by status" data={apps} />
        <Card className="space-y-3 p-4 text-sm">
          <h3 className="font-semibold">Next steps</h3>
          <p>{data.next_meeting ? <>Next meeting: <strong>{data.next_meeting.title}</strong> on {fmtDateTime(data.next_meeting.scheduled_at)}.</> : 'No upcoming meeting scheduled.'}</p>
          <p>{data.logs_open ? `${data.logs_submitted} weekly logs submitted.` : 'Weekly logs open after your placement is verified.'}</p>
          <div className="flex flex-wrap gap-3 text-primary dark:text-blue-400">
            <Link className="underline" to="../internships">Find internships</Link>
            <Link className="underline" to="../profile">Update profile & CV</Link>
            <Link className="underline" to="../applications">My applications</Link>
          </div>
        </Card>
      </div>
    </div>
  )
}
