import { useState } from 'react'
import { ArrowLeft, BarChart3, ClipboardList, Download, Eye, FileText, GraduationCap, Lock, Percent, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { BarChart, DonutChart, HBars } from '@/components/charts'
import { Flash, PageHeader, Pill, selectCls } from '@/components/common'
import { KpiCard, Panel, Reveal, StatusPill } from '@/components/dashboard'
import { EvaluationPanel } from '@/pages/Evaluation'
import { GradePill, type Grade } from '@/components/grade'
import { downloadFile } from '@/lib/api'
import { label } from '@/lib/format'
import { initialParam } from '@/lib/query'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'
import { cn } from '@/lib/utils'

interface Batch { id: number; name: string }
interface Section { id: number; name: string; batch_id: number | null; batch_name: string | null; supervisor_name: string | null; size: number }
interface StudentRow {
  student_id: number; name: string; reg_no: string; placement_state: string
  logs_submitted: number; logs_reviewed: number; reports_submitted: number; reports_reviewed: number
  result: { complete: boolean; weighted_percent: number | null; partial_percent: number | null; passed: boolean | null; published: boolean; missing: string[]; grade: Grade | null }
}
interface SectionAnalytics {
  scope: { section: { id: number; name: string } | null; batch: { id: number; name: string } | null; supervisor: { id: number; name: string } | null }
  students_count: number
  placement: { unplaced: number; pending_verification: number; placed: number; approved: number; placed_total: number; placement_rate_pct: number | null }
  results: { histogram: { label: string; count: number }[]; complete: number; incomplete: number; average_percent: number | null; highest_percent: number | null; lowest_percent: number | null; passed: number; failed: number; published: number }
  logs: { by_status: Record<string, number>; by_week: { week: number; draft: number; submitted: number; reviewed: number; returned: number }[] }
  reports: { by_status: Record<string, number>; by_cycle: { cycle: number; draft: number; submitted: number; reviewed: number; returned: number }[] }
  students: StudentRow[]
}
interface Progress {
  student: { id: number; name: string; reg_no: string; semester: number | null }
  placement_state: string
  logs: { id: number; week_no: number; summary: string | null; hours: number | null; status: string; feedback: string | null }[]
  reports: { id: number; cycle_no: number; content: string | null; status: string; feedback: string | null }[]
}

const LOG_COLORS: Record<string, string> = { reviewed: '#10b981', submitted: '#f59e0b', returned: '#f43f5e', draft: '#94a3b8' }

/**
 * Reports & Analytics: choose a batch/section -> see its analytics and students -> open one student's reports and marks.
 * Everything here is READ-ONLY for the Coordinator; the API rejects any attempt to change marks or reports.
 */
export function CoordinatorReports() {
  const flash = useFlash()
  const [batchId, setBatchId] = useState(() => initialParam<string>('batch', ''))
  const [sectionId, setSectionId] = useState(() => initialParam<string>('section', ''))
  const [studentId, setStudentId] = useState<number | null>(null)
  const batches = useApi<{ items: Batch[] }>('/api/coordinator/batches')
  const sections = useApi<{ items: Section[] }>(`/api/coordinator/sections${batchId ? `?batch_id=${batchId}` : ''}`)
  const q = new URLSearchParams()
  if (sectionId) q.set('section_id', sectionId)
  else if (batchId) q.set('batch_id', batchId)
  const a = useApi<SectionAnalytics>(`/api/coordinator/reports/section-analytics?${q}`)
  const d = a.data
  const [exporting, setExporting] = useState<string | null>(null)
  const batchName = batches.data?.items.find((b) => String(b.id) === batchId)?.name
  const section = sections.data?.items.find((s) => String(s.id) === sectionId)
  // Same naming rule as the API, e.g. "Summer 2026 All Sections Students.xlsx", "Summer 2025 Section A Results.xlsx"
  const exportScope = section ? `${section.batch_name ?? batchName ?? ''} Section ${section.name}`.trim() : batchName ? `${batchName} All Sections` : 'All Batches'
  const runExport = (kind: string) => {
    const p = new URLSearchParams({ format: 'xlsx' })
    if (batchId) p.set('batch_id', batchId)
    if (sectionId) p.set('section_id', sectionId)
    const name = `${exportScope} ${label(kind)}`.replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim()
    setExporting(kind)
    downloadFile(`/api/coordinator/export/${kind}?${p}`, `${name}.xlsx`)
      .then(() => flash.ok(`Downloaded ${name}.xlsx`))
      .catch(flash.fail)
      .finally(() => setExporting(null))
  }
  const scopeName = d?.scope.section ? `Section ${d.scope.section.name}` : d?.scope.batch ? `Batch ${d.scope.batch.name}` : 'All students'

  if (studentId !== null) {
    return <StudentReport id={studentId} scope={scopeName} onBack={() => setStudentId(null)} flash={flash} />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<BarChart3 className="text-primary dark:text-blue-400" size={24} />}
        title="Reports & Analytics"
        hint="Select a batch and section to see its performance, then open a student to read their reports and marks."
      />
      <Flash flash={flash} />

      <Card className="grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-500">Batch</span>
          <select className={cn(selectCls, 'w-full')} value={batchId} onChange={(e) => { setBatchId(e.target.value); setSectionId('') }}>
            <option value="">All batches</option>
            {batches.data?.items.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-500">Section</span>
          <select className={cn(selectCls, 'w-full')} value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={sections.loading}>
            <option value="">{batchId ? 'All sections in this batch' : 'All sections'}</option>
            {sections.data?.items.map((s) => (
              <option key={s.id} value={s.id}>{s.name}{s.batch_name && !batchId ? ` · ${s.batch_name}` : ''} ({s.size} students{s.supervisor_name ? ` · ${s.supervisor_name}` : ''})</option>
            ))}
          </select>
        </label>
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <Lock size={13} /> Read-only view
        </span>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 sm:col-span-3 dark:border-slate-800">
          <span className="mr-1 text-xs font-medium text-slate-500">Export <strong className="text-slate-700 dark:text-slate-200">{exportScope}</strong> to Excel:</span>
          {['students', 'placements', 'applications', 'results'].map((k) => (
            <Button key={k} size="sm" variant="outline" aria-label={`Download ${label(k)}`} disabled={exporting !== null} onClick={() => runExport(k)}>
              <Download size={14} className={exporting === k ? 'animate-bounce' : ''} /> {label(k)}
            </Button>
          ))}
        </div>
      </Card>

      {a.loading && !d && <LoadingRows />}
      {a.error && <ErrorBox message={a.error} onRetry={a.reload} />}
      {d && (
        <div className={cn('space-y-6 transition-opacity', a.loading && 'opacity-60')} aria-busy={a.loading}>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{scopeName}</h2>
            {d.scope.supervisor && <span className="text-sm text-slate-500">Supervisor: {d.scope.supervisor.name}</span>}
          </div>

          {d.students_count === 0 ? (
            <EmptyState title="No students in this selection" hint="Assign students to this section from Students → Batches & Sections." />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Reveal i={0}><KpiCard title="Students" value={d.students_count} icon={<Users size={20} />} tone="blue" footnote={`${d.placement.placed_total} placed (verified)`} /></Reveal>
                <Reveal i={1}>
                  <KpiCard
                    title="Average Result"
                    value={d.results.average_percent === null ? '—' : `${d.results.average_percent}%`}
                    icon={<Percent size={20} />}
                    tone="purple"
                    footnote={d.results.complete > 0 ? `Highest ${d.results.highest_percent}% · lowest ${d.results.lowest_percent}% (${d.results.complete} complete)` : 'No complete results yet'}
                  />
                </Reveal>
                <Reveal i={2}>
                  <KpiCard
                    title="Passed / Failed"
                    value={`${d.results.passed} / ${d.results.failed}`}
                    icon={<GraduationCap size={20} />}
                    tone={d.results.failed > 0 ? 'amber' : 'green'}
                    pill={<StatusPill>{d.results.incomplete} incomplete</StatusPill>}
                  />
                </Reveal>
                <Reveal i={3}>
                  <KpiCard
                    title="Reports Submitted"
                    value={(d.reports.by_status.submitted ?? 0) + (d.reports.by_status.reviewed ?? 0)}
                    icon={<FileText size={20} />}
                    tone="teal"
                    footnote={`${d.reports.by_status.reviewed ?? 0} reviewed · ${d.reports.by_status.returned ?? 0} returned`}
                  />
                </Reveal>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <Reveal i={4}>
                  <Panel title="Final Result Distribution" hint={`${d.results.complete} complete · ${d.results.incomplete} incomplete`}>
                    <BarChart bare title="Final result distribution (%)" color="#6366f1" emptyText="No complete results in this selection yet" data={d.results.histogram.map((b) => ({ label: b.label, value: b.count }))} />
                  </Panel>
                </Reveal>
                <Reveal i={5}>
                  <Panel title="Internship Placement Progress">
                    <DonutChart
                      bare
                      title="Placement progress"
                      centerLabel="Students"
                      showPercent
                      data={[
                        { label: 'Officially approved', value: d.placement.approved, color: '#2563eb' },
                        { label: 'Placed (verified)', value: d.placement.placed, color: '#10b981' },
                        { label: 'Pending verification', value: d.placement.pending_verification, color: '#f59e0b' },
                        { label: 'Without placement', value: d.placement.unplaced, color: '#f87171' },
                      ]}
                    />
                  </Panel>
                </Reveal>
                <Reveal i={6}>
                  <Panel title="Weekly Log Submissions" hint="Submitted + reviewed, per week">
                    <BarChart bare title="Weekly log submissions" color="#14b8a6" emptyText="No weekly logs submitted yet" data={d.logs.by_week.map((w) => ({ label: `W${w.week}`, value: w.submitted + w.reviewed }))} />
                    {Object.keys(d.logs.by_status).length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                        {Object.entries(d.logs.by_status).map(([k, v]) => (
                          <span key={k} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 capitalize dark:bg-slate-800">
                            <span className="h-2 w-2 rounded-full" style={{ background: LOG_COLORS[k] ?? '#94a3b8' }} /> {label(k)}: <strong>{v}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                  </Panel>
                </Reveal>
                <Reveal i={7}>
                  <Panel title="Progress Report Submission" hint={`per reporting cycle · ${d.students_count} students`}>
                    {d.reports.by_cycle.length === 0 ? (
                      <p className="py-8 text-center text-sm text-slate-500">No progress reports yet</p>
                    ) : (
                      <HBars
                        bare
                        title="Reports submitted per cycle"
                        suffix={` of ${d.students_count}`}
                        colors={d.reports.by_cycle.map(() => '#0ea5e9')}
                        data={d.reports.by_cycle.map((c) => ({ label: `Cycle ${c.cycle} (${c.reviewed} reviewed, ${c.returned} returned)`, value: c.submitted + c.reviewed }))}
                      />
                    )}
                  </Panel>
                </Reveal>
              </div>

              <Reveal i={8}>
                <Panel title="Students" icon={<ClipboardList size={17} className="text-primary dark:text-blue-400" />} hint="Select a student to read their reports and marks">
                  <div className="-mx-5 overflow-x-auto px-5">
                    <table className="w-full min-w-[46rem] text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Student</th>
                          <th className="py-2 pr-3 font-medium">Placement</th>
                          <th className="py-2 pr-3 font-medium">Weekly logs</th>
                          <th className="py-2 pr-3 font-medium">Reports</th>
                          <th className="py-2 pr-3 font-medium">Result</th>
                          <th className="py-2 font-medium"><span className="sr-only">Open</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {d.students.map((s) => (
                          <tr key={s.student_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 pr-3"><p className="font-medium text-slate-900 dark:text-slate-100">{s.name}</p><p className="text-xs text-slate-500">{s.reg_no}</p></td>
                            <td className="py-2.5 pr-3"><Pill value={s.placement_state} /></td>
                            <td className="py-2.5 pr-3 tabular-nums">{s.logs_submitted} <span className="text-xs text-slate-500">({s.logs_reviewed} reviewed)</span></td>
                            <td className="py-2.5 pr-3 tabular-nums">{s.reports_submitted} <span className="text-xs text-slate-500">({s.reports_reviewed} reviewed)</span></td>
                            <td className="py-2.5 pr-3">
                              {s.result.complete ? (
                                <span className="flex items-center gap-2">
                                  <strong className="tabular-nums">{s.result.weighted_percent}%</strong>
                                  {s.result.grade && <GradePill grade={s.result.grade} provisional={!s.result.published} />}
                                  <StatusPill tone={s.result.passed ? 'green' : 'rose'}>{s.result.passed ? 'Pass' : 'Fail'}</StatusPill>
                                  {s.result.published && <StatusPill tone="blue">Final</StatusPill>}
                                </span>
                              ) : (
                                <span className="text-xs text-slate-500">Incomplete{s.result.partial_percent ? ` (${s.result.partial_percent}% so far)` : ''}</span>
                              )}
                            </td>
                            <td className="py-2.5 text-right">
                              <Button size="sm" variant="outline" onClick={() => setStudentId(s.student_id)}><Eye size={14} /> View</Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </Reveal>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function StudentReport({ id, scope, onBack, flash }: { id: number; scope: string; onBack: () => void; flash: ReturnType<typeof useFlash> }) {
  const p = useApi<Progress>(`/api/students/${id}/progress`)
  const logsTotal = p.data?.logs.length ?? 0
  const logsDone = p.data?.logs.filter((l) => l.status === 'reviewed' || l.status === 'submitted').length ?? 0
  return (
    <div className="space-y-6">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline dark:text-blue-400">
        <ArrowLeft size={15} /> Back to {scope}
      </button>
      {p.loading && !p.data && <LoadingRows />}
      {p.error && <ErrorBox message={p.error} onRetry={p.reload} />}
      {p.data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{p.data.student.name}</h1>
              <p className="text-sm text-slate-500">{p.data.student.reg_no}{p.data.student.semester ? ` · Semester ${p.data.student.semester}` : ''}</p>
            </div>
            <div className="flex items-center gap-2"><Pill value={p.data.placement_state} /><span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300"><Lock size={12} /> Read-only</span></div>
          </div>
          <Panel title="Marks & Evaluation" hint="Entered by the assigned supervisor">
            <EvaluationPanel id={id} flash={flash} />
          </Panel>
          <Panel title="Progress Reports" hint={`${p.data.reports.length} on record`}>
            {p.data.reports.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">No progress reports yet.</p> : (
              <ul className="space-y-3">
                {p.data.reports.map((r) => (
                  <li key={r.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                    <div className="mb-2 flex items-center justify-between gap-2"><p className="font-semibold">Cycle {r.cycle_no}</p><Pill value={r.status} /></div>
                    <p className="whitespace-pre-line text-sm text-slate-700 dark:text-slate-300">{r.content || 'No content.'}</p>
                    {r.feedback && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300"><strong>Supervisor feedback:</strong> {r.feedback}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Weekly Logs" hint={`${logsDone} of ${logsTotal} submitted`}>
            {logsTotal === 0 ? <p className="py-6 text-center text-sm text-slate-500">No weekly logs yet.</p> : (
              <div className="-mx-5 overflow-x-auto px-5">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800"><tr><th className="py-2 pr-3 font-medium">Week</th><th className="py-2 pr-3 font-medium">Summary</th><th className="py-2 pr-3 font-medium">Hours</th><th className="py-2 font-medium">Status</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {p.data.logs.map((l) => (
                      <tr key={l.id} className="align-top">
                        <td className="py-2 pr-3 font-medium">W{l.week_no}</td>
                        <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">{l.summary || '—'}{l.feedback && <span className="block text-xs text-slate-500">Feedback: {l.feedback}</span>}</td>
                        <td className="py-2 pr-3 tabular-nums">{l.hours ?? '—'}</td>
                        <td className="py-2"><Pill value={l.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <p className="text-xs text-slate-500">This page is read-only. Marks and report reviews can only be changed by the assigned supervisor; the server rejects any change from the Coordinator account.</p>
        </>
      )}
    </div>
  )
}
