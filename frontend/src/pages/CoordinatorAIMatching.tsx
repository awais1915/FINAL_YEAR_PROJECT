import { useState } from 'react'
import { BrainCircuit, Database, FileCheck2, Sparkles, Users } from 'lucide-react'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { PageHeader, selectCls } from '@/components/common'
import { KpiCard, Panel, ProgressRing, Reveal, StatusPill } from '@/components/dashboard'
import { Card } from '@/components/ui/primitives'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { cn } from '@/lib/utils'

interface Overview {
  similarity_backend: string
  configured_model: string
  config: { w_skill: number; w_semantic: number; w_preference: number }
  students_total: number
  students_with_confirmed_cv: number
  match_runs: number
  students_matched: number
  labels: { positive: number; negative: number; by_status: Record<string, number> }
  models: { model_id: string; title: string; label: string; status: string; version?: string | null; task?: string }[]
}
interface Candidate {
  student_id: number; name: string; reg_no: string; score: number | null
  components: { skill: number | null; semantic: number | null; preference: number | null }
  matching_required: string[]; missing_required: string[]; placed: boolean; application_status: string | null
}
interface Candidates {
  opportunity: { id: number; title: string; organisation: string | null; status: string; required_skills: string[]; preferred_skills: string[] }
  evaluated: number; students_without_confirmed_cv: number; similarity_backend: string; score_meaning: string; items: Candidate[]
}
interface OppRow { id: number; title: string; status: string; organisation?: { name: string } | string | null }
interface Section { id: number; name: string; batch_name: string | null }

const pct = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`)

/** Coordinator decision support: rank students for an internship with the same transparent scorer students see. */
export function CoordinatorAIMatching() {
  const ov = useApi<Overview>('/api/coordinator/ai/overview')
  const opps = useApi<{ items: OppRow[] }>('/api/coordinator/opportunities?status=published&size=50')
  const sections = useApi<{ items: Section[] }>('/api/coordinator/sections')
  const [oppId, setOppId] = useState('')
  const [sectionId, setSectionId] = useState('')
  const [includePlaced, setIncludePlaced] = useState(false)
  const q = `/api/coordinator/ai/candidates?opportunity_id=${oppId}${sectionId ? `&section_id=${sectionId}` : ''}${includePlaced ? '&include_placed=true' : ''}`
  const cand = useApi<Candidates>(oppId ? q : null)
  const d = ov.data
  const orgName = (o: OppRow) => (typeof o.organisation === 'string' ? o.organisation : o.organisation?.name) ?? ''

  return (
    <div className="space-y-5">
      <PageHeader icon={<Sparkles className="text-violet-600 dark:text-violet-400" size={24} />} title="AI Matching"
        hint="Rank students for an internship and see how much real data exists for training a ranking model. Decision support only — it never applies or allocates." />

      {ov.error && <ErrorBox message={ov.error} onRetry={ov.reload} />}
      {d && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Reveal i={0}>
            <KpiCard title="Students ready for matching" value={d.students_with_confirmed_cv} suffix={`of ${d.students_total}`} icon={<Users size={20} />} tone="blue"
              footnote="Confirmed CV details" visual={<ProgressRing pct={d.students_total ? (d.students_with_confirmed_cv / d.students_total) * 100 : 0} size={40} label="Share with confirmed CV" />} to="../students" />
          </Reveal>
          <Reveal i={1}><KpiCard title="Match runs logged" value={d.match_runs} icon={<Database size={20} />} tone="purple" footnote={`${d.students_matched} students have run matching`} /></Reveal>
          <Reveal i={2}>
            <KpiCard title="Outcome labels" value={d.labels.positive + d.labels.negative} icon={<FileCheck2 size={20} />} tone="green"
              footnote={`${d.labels.positive} positive (shortlisted / offer) · ${d.labels.negative} rejected`} />
          </Reveal>
          <Reveal i={3}>
            <KpiCard title="Similarity method" value={<span className="text-lg">{d.similarity_backend}</span>} icon={<BrainCircuit size={20} />} tone="slate"
              footnote={`Weights: skills ${Math.round(d.config.w_skill * 100)}% · text ${Math.round(d.config.w_semantic * 100)}% · preferences ${Math.round(d.config.w_preference * 100)}%`} />
          </Reveal>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-4">
          <Card className="grid gap-3 p-4 md:grid-cols-[2fr_1fr_auto] md:items-end">
            <label className="text-sm"><span className="mb-1 block text-xs font-medium text-slate-500">Internship</span>
              <select className={cn(selectCls, 'w-full')} value={oppId} onChange={(e) => setOppId(e.target.value)}>
                <option value="">Select a published internship…</option>
                {opps.data?.items.map((o) => <option key={o.id} value={o.id}>{o.title}{orgName(o) ? ` · ${orgName(o)}` : ''}</option>)}
              </select>
            </label>
            <label className="text-sm"><span className="mb-1 block text-xs font-medium text-slate-500">Section</span>
              <select className={cn(selectCls, 'w-full')} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                <option value="">All sections</option>
                {sections.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}{s.batch_name ? ` · ${s.batch_name}` : ''}</option>)}
              </select>
            </label>
            <label className="flex h-10 items-center gap-2 text-sm"><input type="checkbox" checked={includePlaced} onChange={(e) => setIncludePlaced(e.target.checked)} /> Include placed</label>
          </Card>

          {!oppId && <EmptyState title="Choose an internship" hint="Students with a confirmed CV are ranked by skills, profile similarity and their own preferences." />}
          {oppId && cand.loading && <LoadingRows />}
          {oppId && cand.error && <ErrorBox message={cand.error} onRetry={cand.reload} />}
          {cand.data && (
            <Panel title={`Best-matched students · ${cand.data.opportunity.title}`} hint={`${cand.data.evaluated} evaluated · ${cand.data.students_without_confirmed_cv} without a confirmed CV`}>
              <div className="mb-3 flex flex-wrap gap-1.5 text-xs">
                <span className="text-slate-500">Required:</span>
                {cand.data.opportunity.required_skills.length === 0 ? <span className="text-slate-400">none listed</span> : cand.data.opportunity.required_skills.map((s) => <StatusPill key={s} tone="blue">{s}</StatusPill>)}
              </div>
              {cand.data.items.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">No eligible students in this selection.</p> : (
                <div className="-mx-5 overflow-x-auto px-5">
                  <table className="w-full min-w-[44rem] text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                      <tr><th className="py-2 pr-3 font-medium">#</th><th className="py-2 pr-3 font-medium">Student</th><th className="py-2 pr-3 font-medium">Score</th><th className="py-2 pr-3 font-medium">Skills / Similarity / Prefs</th><th className="py-2 pr-3 font-medium">Missing required</th><th className="py-2 font-medium">Status</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {cand.data.items.map((c, i) => (
                        <tr key={c.student_id} className="align-top">
                          <td className="py-2.5 pr-3 text-slate-400">{i + 1}</td>
                          <td className="py-2.5 pr-3"><p className="font-medium text-slate-900 dark:text-slate-100">{c.name}</p><p className="text-xs text-slate-500">{c.reg_no}</p></td>
                          <td className="py-2.5 pr-3"><span className={cn('text-lg font-bold tabular-nums', (c.score ?? 0) >= 70 ? 'text-emerald-600' : (c.score ?? 0) >= 50 ? 'text-primary' : 'text-amber-600')}>{c.score === null ? '—' : Math.round(c.score)}</span></td>
                          <td className="py-2.5 pr-3 text-xs tabular-nums text-slate-600 dark:text-slate-300">{pct(c.components.skill)} · {pct(c.components.semantic)} · {pct(c.components.preference)}</td>
                          <td className="py-2.5 pr-3 text-xs">{c.missing_required.length ? <span className="text-amber-700 dark:text-amber-400">{c.missing_required.join(', ')}</span> : <span className="text-emerald-700 dark:text-emerald-400">none</span>}</td>
                          <td className="py-2.5"><div className="flex flex-wrap gap-1">{c.application_status && <StatusPill tone="green">Applied · {label(c.application_status)}</StatusPill>}{c.placed && <StatusPill tone="purple">Placed</StatusPill>}{!c.application_status && !c.placed && <StatusPill>Not applied</StatusPill>}</div></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-3 text-xs text-slate-500">{cand.data.score_meaning} Method: {cand.data.similarity_backend}.</p>
            </Panel>
          )}
        </div>

        <aside className="space-y-4">
          <Panel title="Model slots" icon={<BrainCircuit size={16} className="text-violet-600" />}>
            {!d ? <LoadingRows rows={1} /> : (
              <ul className="space-y-2.5 text-sm">
                {d.models.map((m, i) => (
                  <li key={m.model_id ?? i} className="flex items-start justify-between gap-2">
                    <span className="min-w-0"><span className="block font-medium text-slate-800 dark:text-slate-200">{m.title}</span><span className="block text-xs text-slate-500">{m.label}</span></span>
                    <StatusPill tone={m.status === 'connected' ? 'green' : 'amber'}>{m.status === 'connected' ? `Connected${m.version ? ` v${m.version}` : ''}` : label(m.status)}</StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {d && (
            <Panel title="Training readiness" icon={<Database size={16} className="text-primary" />}>
              <p className="text-sm text-slate-600 dark:text-slate-300">A learned ranker needs real outcomes. Each application that reaches shortlist/offer or rejection is one label.</p>
              <ul className="mt-3 space-y-1 text-xs">
                {Object.entries(d.labels.by_status).length === 0 ? <li className="text-slate-500">No applications yet.</li> : Object.entries(d.labels.by_status).map(([k, v]) => (
                  <li key={k} className="flex justify-between"><span className="capitalize text-slate-600 dark:text-slate-300">{label(k)}</span><span className="font-semibold tabular-nums">{v}</span></li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-slate-500">Export features with <code>app.ai.matching.feature_row</code> (see <code>ml/README.md</code>) so training and serving use identical features.</p>
            </Panel>
          )}
        </aside>
      </div>
    </div>
  )
}
