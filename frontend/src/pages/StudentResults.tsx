import { Award, CheckCircle2, Clock, MessageSquareQuote, Printer, XCircle } from 'lucide-react'
import { Card } from '@/components/ui/primitives'
import { Button } from '@/components/ui/button'
import { ErrorBox, LoadingRows } from '@/components/States'
import { PageHeader } from '@/components/common'
import { Panel, Reveal, StatusPill } from '@/components/dashboard'
import { GRADE_STYLE, GradeBadge, type Grade, type GradeBand } from '@/components/grade'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/utils'

interface Result {
  weights: Record<string, number>; pass_percent: number; complete: boolean; weighted_percent: number | null; passed: boolean | null
  missing: string[]; published: boolean; grade: Grade | null; grade_scale: GradeBand[]
  components: Record<string, { obtained: number; maximum: number; comments: string | null } | null>
}

const COMPONENT_HINT: Record<string, string> = {
  onsite_supervisor: 'Evaluation by your organisation supervisor',
  report_viva: 'Final internship report and viva',
  faculty_evaluation: 'Evaluation by your faculty supervisor',
  activity_log: 'Weekly activity logs',
}

export function StudentResults() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<Result>(user ? `/api/students/${user.id}/evaluation` : null)
  if (loading) return <LoadingRows rows={3} />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  const shown = data.published && data.weighted_percent !== null

  return (
    <div className="space-y-5">
      <PageHeader icon={<Award className="text-primary dark:text-blue-400" size={24} />} title="My Result"
        hint="Internship result under CUST absolute grading. Marks appear after your faculty supervisor finalises them."
        action={shown ? <Button variant="outline" size="sm" onClick={() => window.print()}><Printer size={14} /> Print</Button> : undefined} />

      {!shown ? (
        <div>
          <Card className="flex flex-col items-center justify-center gap-3 p-8 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400"><Clock size={28} /></span>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Your result is not published yet</h2>
            <p className="max-w-md text-sm text-slate-500">It will appear here with your letter grade once every component below has been marked and finalised.</p>
            <div className="mt-2 grid w-full max-w-lg gap-2 sm:grid-cols-2">
              {Object.entries(data.weights).map(([k, w]) => (
                <div key={k} className="rounded-xl border border-slate-200 p-3 text-left text-sm dark:border-slate-800">
                  <p className="font-medium text-slate-800 dark:text-slate-200">{label(k)}</p>
                  <p className="text-xs text-slate-500">{w}% of the final result</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : (
        <>
          <Reveal i={0}>
            <Card className="overflow-hidden p-0">
              <div className={cn('h-1.5 w-full', data.grade ? GRADE_STYLE[data.grade.letter]?.solid.split(' ')[0] : 'bg-slate-300')} />
              <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[auto_minmax(0,1fr)] md:items-center">
                {data.grade && <GradeBadge grade={data.grade} percent={data.weighted_percent!} />}
                <div className="space-y-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Final internship result</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
                      Grade {data.grade?.letter}
                      {data.passed
                        ? <StatusPill tone="green" icon={<CheckCircle2 size={13} />}>Passed</StatusPill>
                        : <StatusPill tone="rose" icon={<XCircle size={13} />}>Not passed</StatusPill>}
                    </p>
                  </div>
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      ['Percentage', `${data.weighted_percent}%`],
                      ['Grade points', data.grade ? data.grade.points.toFixed(2) : '—'],
                      ['Academic standing', data.grade?.standing || '—'],
                      ['Pass mark', `${data.pass_percent}%`],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
                        <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{k}</dt>
                        <dd className="mt-0.5 text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-slate-500">Absolute marking: grade {data.grade?.letter} covers {data.grade?.marks}. Fractions are not rounded up.</p>
                </div>
              </div>
            </Card>
          </Reveal>

          <div>
            <Reveal i={1}>
              <Panel title="Marks breakdown" hint="weighted contribution to your final percentage">
                <ul className="grid gap-3 md:grid-cols-2">
                  {Object.entries(data.weights).map(([k, w]) => {
                    const c = data.components[k]
                    const pct = c ? (c.obtained / c.maximum) * 100 : 0
                    const contrib = c ? (c.obtained / c.maximum) * w : 0
                    return (
                      <li key={k} className="rounded-xl border border-slate-100 p-3.5 dark:border-slate-800">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium text-slate-900 dark:text-slate-100">{label(k)}</p>
                            <p className="text-xs text-slate-500">{COMPONENT_HINT[k] ?? ''}{COMPONENT_HINT[k] ? ' · ' : ''}weight {w}%</p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">{c ? `${c.obtained} / ${c.maximum}` : '—'}</p>
                            <p className="text-xs tabular-nums text-slate-500">{contrib.toFixed(2)} of {w} points</p>
                          </div>
                        </div>
                        <div className="mt-2 h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                          <div className={cn('h-2 rounded-full', pct >= 70 ? 'bg-emerald-500' : pct >= 50 ? 'bg-sky-500' : 'bg-red-500')} style={{ width: `${pct}%` }} />
                        </div>
                        {c?.comments && (
                          <p className="mt-2.5 flex gap-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                            <MessageSquareQuote size={14} className="mt-0.5 shrink-0 text-slate-400" /> {c.comments}
                          </p>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-sm font-semibold dark:border-slate-800">
                  <span>Total</span><span className="tabular-nums">{data.weighted_percent}% / 100%</span>
                </div>
              </Panel>
            </Reveal>
          </div>
        </>
      )}
    </div>
  )
}
