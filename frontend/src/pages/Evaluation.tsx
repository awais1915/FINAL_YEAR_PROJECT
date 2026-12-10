import { useState } from 'react'
import { FileText } from 'lucide-react'
import { ConfirmDialog } from '@/components/Dialog'
import { GradePill, type Grade } from '@/components/grade'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, selectCls } from '@/components/common'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import { useStudents } from '@/lib/useStudents'

interface Result {
  weights: Record<string, number>; pass_percent: number; complete: boolean; weighted_percent: number | null; partial_percent: number
  passed: boolean | null; missing: string[]; published: boolean; grade: Grade | null
  components: Record<string, { obtained: number; maximum: number; comments: string | null } | null>
}
function ScoreRow({ id, comp, weight, value, canEdit, flash, onSaved }: { id: number; comp: string; weight: number; value: Result['components'][string]; canEdit: boolean; flash: FlashState; onSaved: () => void }) {
  const [obtained, setObtained] = useState(String(value?.obtained ?? ''))
  const [maximum, setMaximum] = useState(String(value?.maximum ?? '100'))
  const [comments, setComments] = useState(value?.comments ?? '')
  async function save() {
    try { await api(`/api/students/${id}/evaluation/${comp}`, { method: 'PUT', body: JSON.stringify({ obtained: Number(obtained), maximum: Number(maximum), comments: comments || null }) }); flash.ok(`${label(comp)} saved.`); onSaved() } catch (e) { flash.fail(e) }
  }
  return (
    <tr className="border-t border-slate-200 align-top dark:border-slate-800">
      <td className="py-2 pr-2">{label(comp)}<br /><span className="text-xs text-slate-500">weight {weight}%</span></td>
      <td className="pr-2"><Input aria-label={`${comp} obtained`} type="number" min={0} step="0.5" value={obtained} onChange={(e) => setObtained(e.target.value)} disabled={!canEdit} className="w-24" /></td>
      <td className="pr-2"><Input aria-label={`${comp} maximum`} type="number" min={1} value={maximum} onChange={(e) => setMaximum(e.target.value)} disabled={!canEdit} className="w-24" /></td>
      <td className="pr-2"><Input aria-label={`${comp} comments`} value={comments} onChange={(e) => setComments(e.target.value)} disabled={!canEdit} maxLength={2000} /></td>
      <td>{canEdit ? <Button size="sm" disabled={obtained === '' || maximum === ''} onClick={save}>Save</Button> : <span className="text-xs text-slate-500">Read-only</span>}</td>
    </tr>
  )
}

export function EvaluationPanel({ id, flash }: { id: number; flash: FlashState }) {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<Result>(`/api/students/${id}/evaluation`)
  const [confirmFinal, setConfirmFinal] = useState(false)
  if (loading && !data) return <LoadingRows rows={1} />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  // Only the assigned supervisor/examiner may enter or finalise marks; the Coordinator is read-only (enforced by the API too).
  const isExaminer = user?.role === 'supervisor'
  async function finalize() {
    try {
      await api(`/api/students/${id}/evaluation/finalize`, { method: 'POST' })
      flash.ok('Result finalised.')
      setConfirmFinal(false)
      reload()
    } catch (e) {
      flash.fail(e)
    }
  }
  return (
    <Card className="space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span>{data.complete ? <>Total: <strong>{data.weighted_percent}%</strong></> : <>Incomplete: {data.partial_percent}% earned so far. Missing: {data.missing.map(label).join(', ')}</>}</span>
        {data.grade && <GradePill grade={data.grade} provisional={!data.published} />}{data.complete && <Pill value={data.passed ? 'completed' : 'rejected'} />}{data.published && <Pill value="reviewed" />}<span className="text-xs text-slate-500">pass mark {data.pass_percent}%</span>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr className="text-xs text-slate-500"><th>Component</th><th>Obtained</th><th>Maximum</th><th>Comments</th><th /></tr></thead>
        <tbody>{Object.entries(data.weights).map(([k, w]) => <ScoreRow key={`${id}-${k}-${data.components[k]?.obtained ?? 'x'}`} id={id} comp={k} weight={w} value={data.components[k]} canEdit={isExaminer && !data.published} flash={flash} onSaved={reload} />)}</tbody></table></div>
      {isExaminer && <Button size="sm" disabled={!data.complete || data.published} onClick={() => setConfirmFinal(true)}>{data.published ? 'Finalised' : 'Finalise result'}</Button>}
      {!isExaminer && <p className="text-xs text-slate-500">View only. Marks are entered and finalised by the assigned supervisor.</p>}
      <p className="text-xs text-slate-500">Weights and the pass mark come from system configuration. A missing component is never counted as zero.</p>
      <ConfirmDialog
        open={confirmFinal}
        title="Finalise Student Evaluation"
        message="Finalise this result? Once finalised, marks become visible to the student and can no longer be edited."
        confirmLabel="Finalise Result"
        onConfirm={finalize}
        onCancel={() => setConfirmFinal(false)}
      />
    </Card>
  )
}

export function EvaluationPage() {
  const { user } = useAuth()
  const { students, loading, error, reload } = useStudents(user!.role)
  const [sel, setSel] = useState<number | null>(null)
  const flash = useFlash()
  return (
    <div className="space-y-6">
      <PageHeader icon={<FileText className="text-primary dark:text-blue-400" size={24} />} title="Feedback & Evaluation" hint="Enter and finalise marks for your assigned students. The Coordinator can view results but cannot change them." />
      <Flash flash={flash} />
      {loading && <LoadingRows rows={1} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      <label className="block text-sm">Student<select className={`${selectCls} ml-2`} value={sel ?? ''} onChange={(e) => setSel(e.target.value ? Number(e.target.value) : null)}><option value="">Select a student…</option>{students.map((s) => <option key={s.student_id} value={s.student_id}>{s.name} ({s.reg_no})</option>)}</select></label>
      {sel && <EvaluationPanel id={sel} flash={flash} />}
    </div>
  )
}
