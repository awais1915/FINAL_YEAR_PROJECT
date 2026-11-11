import { Award } from 'lucide-react'
import { Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { PageHeader, Pill } from '@/components/common'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useAuth } from '@/lib/auth'

interface Result {
  weights: Record<string, number>; pass_percent: number; complete: boolean; weighted_percent: number | null; passed: boolean | null
  missing: string[]; published: boolean; components: Record<string, { obtained: number; maximum: number; comments: string | null } | null>
}

export function StudentResults() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<Result>(user ? `/api/students/${user.id}/evaluation` : null)
  if (loading) return <LoadingRows rows={2} />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  return (
    <div className="space-y-6">
      <PageHeader icon={<Award className="text-primary dark:text-blue-400" size={24} />} title="My Result" hint="Marks appear here only after the Coordinator publishes your final result." />
      {!data.published ? <Card className="p-6 text-sm">Your result has not been published yet.</Card> : (
        <Card className="space-y-4 p-5 text-sm">
          <div className="flex items-center gap-3"><span className="text-3xl font-bold text-primary dark:text-blue-400">{data.weighted_percent}%</span><Pill value={data.passed ? 'completed' : 'rejected'} /><span>{data.passed ? 'Pass' : 'Fail'} (pass mark {data.pass_percent}%)</span></div>
          <table className="w-full text-left"><thead><tr className="text-xs text-slate-500"><th className="py-1">Component</th><th>Weight</th><th>Marks</th></tr></thead>
            <tbody>{Object.entries(data.weights).map(([k, w]) => { const c = data.components[k]; return <tr key={k} className="border-t border-slate-200 dark:border-slate-800"><td className="py-1.5">{label(k)}</td><td>{w}%</td><td>{c ? `${c.obtained} / ${c.maximum}` : '—'}</td></tr> })}</tbody></table>
        </Card>
      )}
    </div>
  )
}
