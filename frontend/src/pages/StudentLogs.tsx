import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, areaCls } from '@/components/common'
import { api } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface Data {
  open: boolean
  logs: { week_no: number; summary: string | null; hours: number | null; status: string; feedback: string | null }[]
  reports: { cycle_no: number; due_after_week: number; content: string | null; status: string; feedback: string | null }[]
}

function Entry({ kind, no, text, hours, status, feedback, open, flash, onSaved }: { kind: 'logs' | 'reports'; no: number; text: string | null; hours?: number | null; status: string; feedback: string | null; open: boolean; flash: ReturnType<typeof useFlash>; onSaved: () => void }) {
  const locked = status === 'submitted' || status === 'reviewed' || !open
  const [summary, setSummary] = useState(text ?? '')
  const [h, setH] = useState(hours ?? 0)
  const [busy, setBusy] = useState(false)

  async function save(submit: boolean) {
    if (submit && !window.confirm('Submit for review? You cannot edit it afterwards unless it is returned.')) return
    setBusy(true)
    try {
      await api(`/api/student/${kind}/${no}`, { method: 'PUT', body: JSON.stringify({ summary, hours: kind === 'logs' ? h : null, submit }) })
      flash.ok(submit ? 'Submitted for review.' : 'Draft saved.')
      onSaved()
    } catch (e) { flash.fail(e) } finally { setBusy(false) }
  }
  return (
    <Card className="space-y-2 p-4 text-sm">
      <div className="flex items-center justify-between"><h3 className="font-semibold">{kind === 'logs' ? `Week ${no}` : `Progress report ${no}`}</h3><Pill value={status === 'not_started' ? 'open' : status} /></div>
      <textarea aria-label={`${kind} ${no} text`} className={areaCls} rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} disabled={locked} maxLength={5000} placeholder="Describe what you did, learned and any problems (at least 10 characters)." />
      {kind === 'logs' && <label className="block text-xs">Hours worked<Input type="number" min={0} max={80} value={h} onChange={(e) => setH(Number(e.target.value))} disabled={locked} className="mt-1 max-w-[120px]" /></label>}
      {feedback && <p className="rounded-md bg-slate-100 p-2 text-xs dark:bg-slate-800">Feedback: {feedback}</p>}
      {!locked && <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy || summary.trim().length < 10} onClick={() => save(false)}>Save draft</Button><Button size="sm" disabled={busy || summary.trim().length < 10} onClick={() => save(true)}>Submit</Button></div>}
    </Card>
  )
}

export function StudentLogs() {
  const { data, error, loading, reload } = useApi<Data>('/api/student/logs')
  const flash = useFlash()
  if (loading && !data) return <LoadingRows />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  return (
    <div className="space-y-6">
      <PageHeader icon={<ClipboardList className="text-primary dark:text-blue-400" size={24} />} title="Weekly Logs & Progress Reports" hint="Submitted items are reviewed by your faculty supervisor." />
      <Flash flash={flash} />
      {!data.open && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Logs and reports open after the Coordinator verifies your placement.</p>}
      <section className="grid gap-3 md:grid-cols-2">{data.logs.map((l) => <Entry key={`l${l.week_no}`} kind="logs" no={l.week_no} text={l.summary} hours={l.hours} status={l.status} feedback={l.feedback} open={data.open} flash={flash} onSaved={reload} />)}</section>
      <h2 className="font-semibold">Progress reports</h2>
      <section className="grid gap-3 md:grid-cols-2">{data.reports.map((r) => <Entry key={`r${r.cycle_no}`} kind="reports" no={r.cycle_no} text={r.content} status={r.status} feedback={r.feedback} open={data.open} flash={flash} onSaved={reload} />)}</section>
    </div>
  )
}
