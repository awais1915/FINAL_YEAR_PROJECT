import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, areaCls } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'

interface Item { id: number; student: { id: number; name: string }; week_no?: number; cycle_no?: number; text: string | null; hours?: number | null; submitted_at: string }

function ReviewItem({ kind, item, flash, onDone }: { kind: 'log' | 'report'; item: Item; flash: FlashState; onDone: () => void }) {
  const [feedback, setFeedback] = useState('')
  async function decide(decision: 'reviewed' | 'returned') {
    try { await api(`/api/review/${kind}/${item.id}`, { method: 'POST', body: JSON.stringify({ decision, feedback: feedback.trim() || null }) }); flash.ok(decision === 'reviewed' ? 'Marked as reviewed.' : 'Returned to the student.'); onDone() } catch (e) { flash.fail(e) }
  }
  return (
    <Card className="space-y-2 p-4 text-sm">
      <p className="font-semibold">{item.student.name} · {kind === 'log' ? `Week ${item.week_no}` : `Report ${item.cycle_no}`}{item.hours != null ? ` · ${item.hours} h` : ''}</p>
      <p className="text-xs text-slate-500">Submitted {fmtDateTime(item.submitted_at)}</p>
      <p className="whitespace-pre-line">{item.text}</p>
      <textarea aria-label="Feedback" className={areaCls} rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Feedback (required when returning)" />
      <div className="flex gap-2"><Button size="sm" onClick={() => decide('reviewed')}>Approve</Button><Button size="sm" variant="outline" disabled={!feedback.trim()} onClick={() => decide('returned')}>Return for changes</Button></div>
    </Card>
  )
}

export function SupervisorProgress() {
  const { data, error, loading, reload } = useApi<{ logs: Item[]; reports: Item[] }>('/api/review/queue')
  const flash = useFlash()
  return (
    <div className="space-y-6">
      <PageHeader icon={<ClipboardList className="text-primary dark:text-blue-400" size={24} />} title="Student Progress" hint="Weekly logs and progress reports waiting for your review." />
      <Flash flash={flash} />
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.logs.length + data.reports.length === 0 && <EmptyState title="Nothing to review" hint="Submitted logs and reports appear here." />}
      {data?.logs.map((i) => <ReviewItem key={`l${i.id}`} kind="log" item={i} flash={flash} onDone={reload} />)}
      {data?.reports.map((i) => <ReviewItem key={`r${i.id}`} kind="report" item={i} flash={flash} onDone={reload} />)}
    </div>
  )
}
