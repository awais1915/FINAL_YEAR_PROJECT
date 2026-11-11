import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { useApi } from '@/lib/useApi'
import { MODE_LABEL, type WorkMode } from '@/lib/opportunities'

interface Result {
  opportunity_id: number
  score: number | null
  components: { skill: number | null; semantic: number | null; preference: number | null }
  matching_skills: string[]
  missing_required: string[]
  missing_preferred: string[]
  evidence: Record<string, string>
  eligibility: { eligible: boolean; reasons: string[] }
  reasons: string[]
  suggestions: string[]
  opportunity: { id: number; title: string; organisation: string; work_mode: WorkMode; location: string | null; application_method: string }
}
interface Response {
  results: Result[]
  model: { matcher: string; similarity_backend: string } | null
  score_meaning?: string
  message?: string
}

const LABEL: Record<string, string> = { skill: 'Skills', semantic: 'Text similarity', preference: 'Your preferences' }

function Bar({ name, value }: { name: string; value: number | null }) {
  return (
    <div className="text-xs">
      <div className="mb-0.5 flex justify-between text-slate-600 dark:text-slate-400">
        <span>{LABEL[name]}</span>
        <span>{value === null ? 'not scored (info missing)' : `${Math.round(value * 100)}%`}</span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800" role="img" aria-label={`${LABEL[name]} ${value === null ? 'not scored' : Math.round(value * 100) + ' percent'}`}>
        {value !== null && <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.round(value * 100)}%` }} />}
      </div>
    </div>
  )
}

export function Recommendations() {
  const { data, error, loading, reload } = useApi<Response>('/api/student/recommendations')
  const [open, setOpen] = useState<number | null>(null)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
          <Sparkles className="text-primary dark:text-blue-400" size={24} /> AI Matching
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Ranked from your reviewed CV details and the opportunities the Coordinator has published. The score shows relevance, not your chance of being selected.
        </p>
      </div>

      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.results.length === 0 && <EmptyState title="No recommendations yet" hint={data.message ?? 'Published opportunities will appear here.'} />}

      {data && data.results.length > 0 && (
        <>
          {data.model && <p className="text-xs text-slate-500 dark:text-slate-400">Similarity method: {data.model.similarity_backend} · matcher {data.model.matcher}</p>}
          <div className="space-y-3">
            {data.results.map((r) => (
              <Card key={r.opportunity_id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-bold text-slate-900 dark:text-slate-100">{r.opportunity.title}</h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">{r.opportunity.organisation} · {MODE_LABEL[r.opportunity.work_mode]}{r.opportunity.location ? ` · ${r.opportunity.location}` : ''}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-bold text-primary dark:text-blue-400">{r.score === null ? '—' : `${Math.round(r.score)}`}<span className="text-sm font-medium text-slate-500">{r.score === null ? '' : ' / 100'}</span></p>
                    {!r.eligibility.eligible && <Badge className="bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">Not eligible</Badge>}
                  </div>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  {(['skill', 'semantic', 'preference'] as const).map((k) => <Bar key={k} name={k} value={r.components[k]} />)}
                </div>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => setOpen(open === r.opportunity_id ? null : r.opportunity_id)} aria-expanded={open === r.opportunity_id}>
                  {open === r.opportunity_id ? 'Hide explanation' : 'Why this match?'}
                </Button>
                {open === r.opportunity_id && (
                  <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
                    {r.eligibility.reasons.map((x) => <p key={x} className="text-rose-700 dark:text-rose-300">{x}</p>)}
                    <ul className="list-disc space-y-1 pl-5 text-slate-700 dark:text-slate-300">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                    {r.matching_skills.length > 0 && (
                      <div><p className="mb-1 font-medium">Skills you have</p>
                        <div className="flex flex-wrap gap-1.5">{r.matching_skills.map((s) => <Badge key={s} className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">{s}</Badge>)}</div>
                        <ul className="mt-2 space-y-1 text-xs text-slate-500 dark:text-slate-400">{Object.entries(r.evidence).map(([s, e]) => <li key={s}><strong>{s}:</strong> {e}</li>)}</ul></div>
                    )}
                    {r.missing_required.length > 0 && (
                      <div><p className="mb-1 font-medium">Required skills not in your profile</p>
                        <div className="flex flex-wrap gap-1.5">{r.missing_required.map((s) => <Badge key={s} className="bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">{s}</Badge>)}</div></div>
                    )}
                    {r.missing_preferred.length > 0 && <p className="text-xs text-slate-500 dark:text-slate-400">Preferred, not in your profile: {r.missing_preferred.join(', ')}</p>}
                    {r.suggestions.map((x) => <p key={x} className="text-xs text-slate-600 dark:text-slate-400">{x}</p>)}
                    <p className="text-xs text-slate-500 dark:text-slate-400">If a skill is missing but you have it, add it in Profile &amp; CV and confirm your details.</p>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
