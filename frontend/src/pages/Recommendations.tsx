import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  BookOpen,
  CheckCircle2,
  Columns3,
  ExternalLink,
  History,
  MapPin,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Target,
  Timer,
  TrendingUp,
  X,
} from 'lucide-react'
import { Modal } from '@/components/Dialog'
import { EmptyState, ErrorBox } from '@/components/States'
import { selectCls } from '@/components/common'
import { DashboardSkeleton, KpiCard, Panel, ProgressRing, Reveal, StatusPill } from '@/components/dashboard'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { ApplyBox } from '@/pages/StudentOpportunities'
import { fmtDate, fmtDateTime, label } from '@/lib/format'
import { MODE_LABEL, type WorkMode } from '@/lib/opportunities'
import { useApi } from '@/lib/useApi'
import { cn } from '@/lib/utils'

type Comp = 'skill' | 'semantic' | 'preference'
interface Result {
  opportunity_id: number
  score: number | null
  components: Record<Comp, number | null>
  weights_used: Partial<Record<Comp, number>>
  matching_skills: string[]
  matching_required: string[]
  missing_required: string[]
  missing_preferred: string[]
  evidence: Record<string, string>
  eligibility: { eligible: boolean; reasons: string[] }
  reasons: string[]
  suggestions: string[]
  learned_score?: number
  application_status: string | null
  opportunity: {
    id: number; title: string; organisation: string; work_mode: WorkMode; location: string | null; application_method: string
    application_url: string | null; domain: string | null; stipend: string | null; duration_weeks: number | null
    application_deadline: string | null; source_name: string | null
  }
}
interface Gap { skill: string; opportunities: number; would_complete: number; examples: string[]; resources: { id: number; title: string }[] }
interface Insights {
  summary: { total: number; eligible: number; strong: number; good: number; low: number; unscored: number; average: number | null; best: number | null }
  skill_gaps: Gap[]
  readiness: { percent: number; skills_count: number; items: { key: string; label: string; done: boolean; why: string }[] }
  default_weights: { w_skill: number; w_semantic: number; w_preference: number }
  custom_weights: boolean
}
interface Response {
  results: Result[]
  model: { matcher: string; similarity_backend: string } | null
  ranking_model?: { status: string; label: string; method: string }
  score_meaning?: string
  message?: string
  insights?: Insights
}
interface RunHistory { id: number; at: string; matches: number; eligible: number; best: number | null; average: number | null; custom_weights: boolean }

const COMP_LABEL: Record<Comp, string> = { skill: 'Skills', semantic: 'Profile similarity', preference: 'Preferences' }
const band = (s: number | null) => (s === null ? 'unscored' : s >= 70 ? 'strong' : s >= 50 ? 'good' : 'low')
const BAND: Record<string, { label: string; tone: 'green' | 'blue' | 'amber' | 'slate'; ring: 'green' | 'blue' | 'amber' }> = {
  strong: { label: 'Strong match', tone: 'green', ring: 'green' },
  good: { label: 'Good match', tone: 'blue', ring: 'blue' },
  low: { label: 'Low match', tone: 'amber', ring: 'amber' },
  unscored: { label: 'Not scored', tone: 'slate', ring: 'blue' },
}

function MiniBar({ name, value }: { name: Comp; value: number | null }) {
  return (
    <div className="text-[11px]">
      <div className="mb-0.5 flex justify-between text-slate-500 dark:text-slate-400">
        <span>{COMP_LABEL[name]}</span><span className="tabular-nums">{value === null ? 'n/a' : `${Math.round(value * 100)}%`}</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
        {value !== null && <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.round(value * 100)}%` }} />}
      </div>
    </div>
  )
}

export function Recommendations() {
  const [weights, setWeights] = useState<{ w_skill: number; w_semantic: number; w_preference: number } | null>(null)
  const q = weights ? `?w_skill=${weights.w_skill}&w_semantic=${weights.w_semantic}&w_preference=${weights.w_preference}` : ''
  const { data, error, loading, reload } = useApi<Response>(`/api/student/recommendations${q}`)
  const history = useApi<{ items: RunHistory[] }>('/api/student/recommendations/history')
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState('')
  const [bandF, setBandF] = useState('')
  const [sort, setSort] = useState<'score' | 'deadline' | 'skills'>('score')
  const [eligibleOnly, setEligibleOnly] = useState(true)
  const [hideApplied, setHideApplied] = useState(false)
  const [detail, setDetail] = useState<Result | null>(null)
  const [compare, setCompare] = useState<number[]>([])
  const [showCompare, setShowCompare] = useState(false)
  const [tuning, setTuning] = useState(false)

  const results = useMemo(() => {
    const t = search.trim().toLowerCase()
    const rows = (data?.results ?? []).filter((r) =>
      (!t || `${r.opportunity.title} ${r.opportunity.organisation} ${r.opportunity.domain ?? ''}`.toLowerCase().includes(t)) &&
      (!mode || r.opportunity.work_mode === mode) && (!bandF || band(r.score) === bandF) &&
      (!eligibleOnly || r.eligibility.eligible) && (!hideApplied || !r.application_status))
    if (sort === 'deadline') rows.sort((a, b) => (a.opportunity.application_deadline ?? '9999').localeCompare(b.opportunity.application_deadline ?? '9999'))
    if (sort === 'skills') rows.sort((a, b) => a.missing_required.length - b.missing_required.length || (b.score ?? -1) - (a.score ?? -1))
    return rows
  }, [data, search, mode, bandF, sort, eligibleOnly, hideApplied])

  const rerun = () => { reload(); history.reload() }
  const toggleCompare = (id: number) => setCompare((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= 3 ? c : [...c, id]))
  const ins = data?.insights

  if (loading && !data) return <DashboardSkeleton kpis={4} />

  return (
    <div className="space-y-5 pb-16">
      <Reveal i={0}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              <Sparkles className="text-violet-600 dark:text-violet-400" size={24} /> AI Matching
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Ranked from your confirmed CV, your preferences and the internships published by the Coordinator. Scores show relevance, not your chance of selection.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setTuning(true)}><SlidersHorizontal size={14} /> Tune weights{ins?.custom_weights ? ' (custom)' : ''}</Button>
            <Button variant="ai" size="sm" onClick={rerun} disabled={loading}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Re-run matching</Button>
          </div>
        </div>
      </Reveal>

      {error && (
        <Card className="space-y-3 p-6 text-sm">
          <ErrorBox message={error} onRetry={reload} />
          {/CV|confirm/i.test(error) && <Link to="../profile" className="inline-flex h-10 items-center rounded-lg bg-success px-4 font-medium text-white hover:bg-green-700">Upload & confirm CV</Link>}
        </Card>
      )}
      {data && data.results.length === 0 && <EmptyState title="No matches yet" hint={data.message ?? 'Published internships will appear here.'} />}

      {data && data.results.length > 0 && ins && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Reveal i={1}><KpiCard title="Eligible matches" value={ins.summary.eligible} suffix={`of ${ins.summary.total}`} icon={<Target size={20} />} tone="blue" footnote="Open, published internships" /></Reveal>
            <Reveal i={2}><KpiCard title="Strong matches" value={ins.summary.strong} icon={<CheckCircle2 size={20} />} tone="green" footnote={`${ins.summary.good} good · ${ins.summary.low} low (score bands 70+ / 50–69 / <50)`} /></Reveal>
            <Reveal i={3}><KpiCard title="Average score" value={ins.summary.average ?? '—'} icon={<TrendingUp size={20} />} tone="purple" footnote={`Best: ${ins.summary.best ?? '—'} / 100`} /></Reveal>
            <Reveal i={4}>
              <KpiCard title="Profile readiness" value={`${ins.readiness.percent}%`} icon={<Sparkles size={20} />} tone={ins.readiness.percent >= 80 ? 'green' : 'amber'}
                footnote={`${ins.readiness.skills_count} confirmed skills`} visual={<ProgressRing pct={ins.readiness.percent} tone={ins.readiness.percent >= 80 ? 'green' : 'amber'} size={40} label="Profile readiness" />} to="../profile" />
            </Reveal>
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
            <div className="min-w-0 space-y-4">
              <Card className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
                <label className="relative">
                  <span className="sr-only">Search matches</span>
                  <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, company or domain" className="pl-9" />
                </label>
                <select aria-label="Work mode" className={selectCls} value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="">All work modes</option><option value="onsite">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option>
                </select>
                <select aria-label="Match strength" className={selectCls} value={bandF} onChange={(e) => setBandF(e.target.value)}>
                  <option value="">All strengths</option><option value="strong">Strong (70+)</option><option value="good">Good (50–69)</option><option value="low">Low (&lt;50)</option>
                </select>
                <select aria-label="Sort" className={selectCls} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
                  <option value="score">Best score first</option><option value="skills">Fewest missing skills</option><option value="deadline">Closest deadline</option>
                </select>
                <div className="flex flex-wrap gap-4 px-1 text-xs text-slate-600 sm:col-span-2 lg:col-span-4 dark:text-slate-300">
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={eligibleOnly} onChange={(e) => setEligibleOnly(e.target.checked)} /> Eligible only</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={hideApplied} onChange={(e) => setHideApplied(e.target.checked)} /> Hide applied</label>
                  <span className="ml-auto text-slate-500">{results.length} shown · select up to 3 to compare</span>
                </div>
              </Card>

              {results.length === 0 ? <EmptyState title="No match fits these filters" hint="Clear a filter to see more." /> : (
                <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                  {results.map((r, i) => {
                    const b = BAND[band(r.score)]
                    const reqTotal = r.matching_required.length + r.missing_required.length
                    const picked = compare.includes(r.opportunity_id)
                    return (
                      <Reveal key={r.opportunity_id} i={Math.min(i, 8) + 5}>
                        <Card className={cn('flex h-full flex-col gap-3 p-4 transition hover:shadow-md', picked && 'ring-2 ring-violet-400')}>
                          <div className="flex items-start gap-3">
                            <div className="relative shrink-0">
                              <ProgressRing pct={r.score ?? 0} tone={b.ring} size={52} label={`Score ${r.score ?? 'not scored'}`} />
                              <span className="absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{r.score === null ? '—' : Math.round(r.score)}</span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 font-semibold leading-snug text-slate-900 dark:text-slate-100">{r.opportunity.title}</p>
                              <p className="truncate text-xs text-slate-500">{r.opportunity.organisation}</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">{MODE_LABEL[r.opportunity.work_mode]}</span>
                            {r.opportunity.location && <span className="flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800"><MapPin size={11} />{r.opportunity.location}</span>}
                            {r.opportunity.duration_weeks && <span className="flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800"><Timer size={11} />{r.opportunity.duration_weeks} wk</span>}
                          </div>
                          <div className="space-y-1.5">{(['skill', 'semantic', 'preference'] as const).map((k) => <MiniBar key={k} name={k} value={r.components[k]} />)}</div>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            {reqTotal > 0 ? <><strong>{r.matching_required.length}/{reqTotal}</strong> required skills</> : 'No required skills listed'}
                            {r.missing_required.length > 0 && <span className="text-amber-700 dark:text-amber-400"> · missing {r.missing_required.slice(0, 2).join(', ')}{r.missing_required.length > 2 ? '…' : ''}</span>}
                          </p>
                          <div className="mt-auto flex flex-wrap items-center gap-2">
                            <StatusPill tone={b.tone}>{b.label}</StatusPill>
                            {!r.eligibility.eligible && <StatusPill tone="rose">Not eligible</StatusPill>}
                            {r.application_status && <StatusPill tone="green">Applied · {label(r.application_status)}</StatusPill>}
                          </div>
                          <div className="flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                            <Button size="sm" variant="outline-ai" className="flex-1" onClick={() => setDetail(r)}>Why this match?</Button>
                            <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                              <input type="checkbox" checked={picked} disabled={!picked && compare.length >= 3} onChange={() => toggleCompare(r.opportunity_id)} /> Compare
                            </label>
                          </div>
                        </Card>
                      </Reveal>
                    )
                  })}
                </div>
              )}
              <p className="text-xs text-slate-500">Method: {data.ranking_model?.method ?? 'rule-based relevance score'} · similarity {data.model?.similarity_backend} · matcher {data.model?.matcher}. {data.score_meaning}</p>
            </div>

            <aside className="space-y-4">
              <Panel title="Improve your matches" icon={<Sparkles size={16} className="text-violet-600" />} to="../profile" linkText="Profile">
                <ul className="space-y-2 text-sm">
                  {ins.readiness.items.map((it) => (
                    <li key={it.key} className="flex items-start gap-2" title={it.why}>
                      {it.done ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-500" /> : <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-amber-400" />}
                      <span className={it.done ? 'text-slate-500 line-through decoration-slate-300' : 'text-slate-800 dark:text-slate-200'}>{it.label}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="Skills to learn next" icon={<BookOpen size={16} className="text-primary" />} hint="from your eligible matches">
                {ins.skill_gaps.length === 0 ? <p className="text-sm text-slate-500">You have every required skill of your eligible matches.</p> : (
                  <ul className="space-y-3">
                    {ins.skill_gaps.map((g) => (
                      <li key={g.skill} className="text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-slate-100">{g.skill}</span>
                          <span className="text-xs text-slate-500">in {g.opportunities} {g.opportunities === 1 ? 'match' : 'matches'}</span>
                        </div>
                        {g.would_complete > 0 && <p className="text-xs text-emerald-700 dark:text-emerald-400">Completes all required skills for {g.would_complete} {g.would_complete === 1 ? 'internship' : 'internships'}</p>}
                        {g.resources.length > 0 && (
                          <p className="text-xs">{g.resources.map((r) => <Link key={r.id} to="../resources" className="mr-2 text-primary hover:underline dark:text-blue-400">📘 {r.title}</Link>)}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel title="Match history" icon={<History size={16} className="text-slate-500" />}>
                {(history.data?.items ?? []).length === 0 ? <p className="text-sm text-slate-500">No earlier runs.</p> : (
                  <ul className="space-y-1.5 text-xs">
                    {history.data?.items.slice(0, 5).map((h) => (
                      <li key={h.id} className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                        <span>{fmtDateTime(h.at)}{h.custom_weights ? ' · custom' : ''}</span>
                        <span className="tabular-nums">best {h.best ?? '—'} · avg {h.average ?? '—'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </aside>
          </div>
        </>
      )}

      {compare.length > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto flex w-[min(36rem,calc(100%-2rem))] items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-white px-4 py-3 shadow-xl dark:border-violet-900 dark:bg-slate-900">
          <span className="text-sm text-slate-700 dark:text-slate-200">{compare.length} selected for comparison</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setCompare([])}><X size={14} /> Clear</Button>
            <Button size="sm" variant="ai" disabled={compare.length < 2} onClick={() => setShowCompare(true)}><Columns3 size={14} /> Compare</Button>
          </div>
        </div>
      )}

      {detail && <DetailModal r={detail} onClose={() => setDetail(null)} />}
      {showCompare && data && <CompareModal rows={data.results.filter((r) => compare.includes(r.opportunity_id))} onClose={() => setShowCompare(false)} />}
      {tuning && ins && (
        <TuneModal current={weights ?? ins.default_weights} defaults={ins.default_weights} onClose={() => setTuning(false)}
          onApply={(w) => { setWeights(w); setTuning(false) }} onReset={() => { setWeights(null); setTuning(false) }} />
      )}
    </div>
  )
}

function DetailModal({ r, onClose }: { r: Result; onClose: () => void }) {
  const o = r.opportunity
  return (
    <Modal open title={o.title} description={`${o.organisation} · ${MODE_LABEL[o.work_mode]}${o.location ? ` · ${o.location}` : ''}`} onClose={onClose} maxWidthClass="max-w-2xl">
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div className="relative">
            <ProgressRing pct={r.score ?? 0} tone={BAND[band(r.score)].ring} size={64} label="Overall score" />
            <span className="absolute inset-0 flex items-center justify-center text-lg font-bold">{r.score === null ? '—' : Math.round(r.score)}</span>
          </div>
          <div className="min-w-[14rem] flex-1 space-y-2">
            {(['skill', 'semantic', 'preference'] as const).map((k) => (
              <div key={k}>
                <MiniBar name={k} value={r.components[k]} />
                {r.weights_used[k] !== undefined && <p className="text-[10px] text-slate-400">weight {Math.round((r.weights_used[k] ?? 0) * 100)}%</p>}
              </div>
            ))}
          </div>
        </div>
        {r.eligibility.reasons.map((x) => <p key={x} className="rounded-lg bg-rose-50 p-2 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{x}</p>)}
        <ul className="list-disc space-y-1 pl-5 text-slate-700 dark:text-slate-300">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 font-medium">Skills you have</p>
            {r.matching_skills.length === 0 ? <p className="text-xs text-slate-500">None of the listed skills yet.</p> : (
              <div className="flex flex-wrap gap-1.5">{r.matching_skills.map((s) => <StatusPill key={s} tone="green">{s}</StatusPill>)}</div>
            )}
          </div>
          <div>
            <p className="mb-1 font-medium">Missing required skills</p>
            {r.missing_required.length === 0 ? <p className="text-xs text-emerald-700 dark:text-emerald-400">None — you list every required skill.</p> : (
              <div className="flex flex-wrap gap-1.5">{r.missing_required.map((s) => <StatusPill key={s} tone="amber">{s}</StatusPill>)}</div>
            )}
            {r.missing_preferred.length > 0 && <p className="mt-1 text-xs text-slate-500">Preferred, not listed: {r.missing_preferred.join(', ')}</p>}
          </div>
        </div>
        {Object.keys(r.evidence).length > 0 && (
          <details className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/50">
            <summary className="cursor-pointer font-medium">Evidence from your profile</summary>
            <ul className="mt-2 space-y-1 text-slate-600 dark:text-slate-300">{Object.entries(r.evidence).map(([s, e]) => <li key={s}><strong>{s}:</strong> {e}</li>)}</ul>
          </details>
        )}
        <dl className="grid gap-1 text-xs text-slate-600 sm:grid-cols-2 dark:text-slate-300">
          {o.domain && <div><dt className="inline text-slate-500">Domain: </dt><dd className="inline">{o.domain}</dd></div>}
          {o.duration_weeks && <div><dt className="inline text-slate-500">Duration: </dt><dd className="inline">{o.duration_weeks} weeks (verified)</dd></div>}
          {o.stipend && <div><dt className="inline text-slate-500">Stipend: </dt><dd className="inline">{o.stipend}</dd></div>}
          {o.application_deadline && <div><dt className="inline text-slate-500">Apply by: </dt><dd className="inline">{fmtDate(o.application_deadline)}</dd></div>}
        </dl>
        <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
          {r.application_status ? (
            <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400"><CheckCircle2 size={16} /> You applied · {label(r.application_status)}. <Link to="../applications" className="text-primary underline">Track it</Link></p>
          ) : !r.eligibility.eligible ? (
            <p className="text-slate-500">This internship cannot be applied to right now.</p>
          ) : o.application_method === 'internal' ? (
            <ApplyBox oppId={o.id} />
          ) : o.application_url ? (
            <a href={o.application_url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-success px-4 font-medium text-white hover:bg-green-700">
              Apply on {o.source_name === 'jobicy' ? 'Jobicy' : 'the organisation’s site'} <ExternalLink size={14} />
            </a>
          ) : <p className="text-slate-500">No application link was provided.</p>}
        </div>
      </div>
    </Modal>
  )
}

function CompareModal({ rows, onClose }: { rows: Result[]; onClose: () => void }) {
  const line = (name: string, f: (r: Result) => ReactNode) => (
    <tr className="align-top"><th scope="row" className="whitespace-nowrap py-2 pr-3 text-left text-xs font-medium text-slate-500">{name}</th>{rows.map((r) => <td key={r.opportunity_id} className="py-2 pr-3">{f(r)}</td>)}</tr>
  )
  return (
    <Modal open title="Compare matches" onClose={onClose} maxWidthClass="max-w-4xl">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead><tr><th />{rows.map((r) => <th key={r.opportunity_id} className="pb-2 pr-3 text-left"><p className="font-semibold">{r.opportunity.title}</p><p className="text-xs font-normal text-slate-500">{r.opportunity.organisation}</p></th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {line('Overall score', (r) => <strong className="text-lg tabular-nums">{r.score === null ? '—' : Math.round(r.score)}</strong>)}
            {(['skill', 'semantic', 'preference'] as const).map((k) => line(COMP_LABEL[k], (r) => (r.components[k] === null ? 'n/a' : `${Math.round((r.components[k] ?? 0) * 100)}%`)))}
            {line('Required skills', (r) => `${r.matching_required.length}/${r.matching_required.length + r.missing_required.length}`)}
            {line('Missing', (r) => (r.missing_required.length ? r.missing_required.join(', ') : '—'))}
            {line('Work mode', (r) => MODE_LABEL[r.opportunity.work_mode])}
            {line('Location', (r) => r.opportunity.location ?? '—')}
            {line('Duration', (r) => (r.opportunity.duration_weeks ? `${r.opportunity.duration_weeks} weeks` : '—'))}
            {line('Stipend', (r) => r.opportunity.stipend ?? 'Not stated')}
            {line('Apply by', (r) => (r.opportunity.application_deadline ? fmtDate(r.opportunity.application_deadline) : 'Open'))}
            {line('Status', (r) => (r.application_status ? `Applied · ${label(r.application_status)}` : r.eligibility.eligible ? 'Not applied' : 'Not eligible'))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

function TuneModal({ current, defaults, onClose, onApply, onReset }: {
  current: { w_skill: number; w_semantic: number; w_preference: number }; defaults: { w_skill: number; w_semantic: number; w_preference: number }
  onClose: () => void; onApply: (w: { w_skill: number; w_semantic: number; w_preference: number }) => void; onReset: () => void
}) {
  const [w, setW] = useState(current)
  const total = w.w_skill + w.w_semantic + w.w_preference
  const rows: [keyof typeof w, string, string][] = [
    ['w_skill', 'Skills', 'How many required/preferred skills you list'],
    ['w_semantic', 'Profile similarity', 'How close your projects and experience text is to the role'],
    ['w_preference', 'Preferences', 'Domain, work mode and location you chose'],
  ]
  return (
    <Modal open title="Tune matching weights" description="A what-if view: weights are normalised to 100%. Default weights are used everywhere else." onClose={onClose}>
      <div className="space-y-4 text-sm">
        {rows.map(([k, name, hint]) => (
          <label key={k} className="block">
            <span className="flex justify-between"><span className="font-medium">{name}</span><span className="tabular-nums text-slate-500">{total > 0 ? Math.round((w[k] / total) * 100) : 0}%</span></span>
            <input type="range" min={0} max={1} step={0.05} value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} className="w-full accent-violet-600" aria-label={`${name} weight`} />
            <span className="text-xs text-slate-500">{hint}</span>
          </label>
        ))}
        {total === 0 && <p className="text-xs text-rose-600">At least one weight must be above 0.</p>}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onReset}>Reset to defaults ({Math.round(defaults.w_skill * 100)}/{Math.round(defaults.w_semantic * 100)}/{Math.round(defaults.w_preference * 100)})</Button>
          <Button variant="ai" disabled={total === 0} onClick={() => onApply(w)}>Apply weights</Button>
        </div>
      </div>
    </Modal>
  )
}
