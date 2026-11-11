import { useState } from 'react'
import { BarChart3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { BarChart, HBars } from '@/components/charts'
import { Flash, PageHeader, Pill } from '@/components/common'
import { toBars, type Analytics } from '@/pages/CoordinatorHome'
import { EvaluationPanel } from '@/pages/Evaluation'
import { downloadFile } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface Results { items: { student_id: number; name: string; reg_no: string; complete: boolean; weighted_percent: number | null; passed: boolean | null; published: boolean; missing: string[] }[] }

export function CoordinatorReports() {
  const a = useApi<Analytics>('/api/coordinator/analytics')
  const r = useApi<Results>('/api/coordinator/results')
  const [sel, setSel] = useState<number | null>(null)
  const flash = useFlash()
  return (
    <div className="space-y-6">
      <PageHeader icon={<BarChart3 className="text-primary dark:text-blue-400" size={24} />} title="Reports & Analytics" hint="Charts use live database counts. Exports are CSV files."
        action={<div className="flex flex-wrap gap-2">{['students', 'placements', 'applications', 'results'].map((k) => <Button key={k} size="sm" variant="outline" onClick={() => downloadFile(`/api/coordinator/export/${k}`, `${k}.csv`).catch(flash.fail)}>Export {k}</Button>)}</div>} />
      <Flash flash={flash} />
      {a.loading && <LoadingRows />}
      {a.error && <ErrorBox message={a.error} onRetry={a.reload} />}
      {a.data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <BarChart title="Final result distribution (%)" hint={`${a.data.result_histogram.complete} complete, ${a.data.result_histogram.incomplete} incomplete`} data={a.data.result_histogram.bins.map((b) => ({ label: b.label, value: b.count }))} />
          <BarChart title="Weekly log submissions" data={a.data.log_submissions_by_week.map((w) => ({ label: `W${w.week}`, value: w.submitted + w.reviewed }))} />
          <HBars title="Registration stages" data={toBars(a.data.registration_stages)} />
          <HBars title="Opportunities by status" data={toBars(a.data.opportunities_by_status)} />
        </div>
      )}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Student Marks &amp; Evaluation Reports (Read-Only)</h2>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            Coordinator View Only — Marks entered by Assigned Supervisors
          </span>
        </div>
        {r.loading && <LoadingRows rows={1} />}
        {r.error && <ErrorBox message={r.error} onRetry={r.reload} />}
        {r.data?.items.length === 0 && <EmptyState title="No students" />}
        <div className="space-y-2">{r.data?.items.map((s) => (
          <div key={s.student_id} className="space-y-2">
            <Card className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <div><span className="font-semibold">{s.name}</span> <span className="text-slate-500">{s.reg_no}</span></div>
              <div className="flex items-center gap-2"><span>{s.complete ? `${s.weighted_percent}%` : 'incomplete'}</span>{s.complete && <Pill value={s.passed ? 'completed' : 'rejected'} />}{s.published && <Pill value="reviewed" />}
                <Button size="sm" variant="outline" onClick={() => setSel(sel === s.student_id ? null : s.student_id)} aria-expanded={sel === s.student_id}>{sel === s.student_id ? 'Close' : 'View marks'}</Button></div>
            </Card>
            {sel === s.student_id && <EvaluationPanel id={s.student_id} flash={flash} />}
          </div>))}</div>
      </section>
    </div>
  )
}
