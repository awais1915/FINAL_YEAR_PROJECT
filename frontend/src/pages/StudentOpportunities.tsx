import { useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { Briefcase, ExternalLink, MapPin, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { useApi } from '@/lib/useApi'
import { MODE_LABEL, type Opportunity, type Page } from '@/lib/opportunities'

export function StudentOpportunities() {
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<number | null>(null)
  const params = new URLSearchParams({ page: String(page), size: '10' })
  if (q.trim()) params.set('q', q.trim())
  if (mode) params.set('work_mode', mode)
  const { data, error, loading, reload } = useApi<Page<Opportunity>>(`/api/opportunities?${params}`)
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
          <Briefcase className="text-primary dark:text-blue-400" size={24} /> Discover Internships
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Only opportunities approved by the Internship Coordinator are listed here.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-3 text-slate-400" size={16} aria-hidden />
          <Input
            aria-label="Search internships"
            placeholder="Search by title, organisation or domain"
            className="pl-9"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <select
          aria-label="Filter by work mode"
          className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All modes</option>
          <option value="onsite">On-site</option>
          <option value="remote">Virtual</option>
          <option value="hybrid">Hybrid</option>
        </select>
      </div>

      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!loading && !error && data && data.items.length === 0 && (
        <EmptyState title="No internships found" hint="Nothing matches yet. Opportunities appear here after Coordinator approval." />
      )}

      {!loading && !error && data && data.items.length > 0 && (
        <>
          <div className="space-y-3">
            {data.items.map((o) => (
              <Card key={o.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{o.title}</h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {o.organisation.name}
                      {o.organisation.verified && <Badge className="ml-2 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">Verified organisation</Badge>}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1"><MapPin size={12} />{o.location ?? 'Location not stated'}</span>
                      <span>{MODE_LABEL[o.work_mode]}</span>
                      <span>{o.duration_weeks ? `${o.duration_weeks} weeks` : 'Duration not stated'}</span>
                      <span>{o.application_deadline ? `Deadline ${o.application_deadline}` : 'No deadline stated'}</span>
                    </p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setOpenId(openId === o.id ? null : o.id)} aria-expanded={openId === o.id}>
                    {openId === o.id ? 'Hide details' : 'View details'}
                  </Button>
                </div>
                {openId === o.id && (
                  <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
                    {/* External text is rendered as plain text only (never as HTML). */}
                    <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">{o.description ?? 'No description provided.'}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {o.required_skills.map((s) => <Badge key={s} className="bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">{s}</Badge>)}
                      {o.preferred_skills.map((s) => <Badge key={s}>{s} (preferred)</Badge>)}
                    </div>
                    {o.application_method === 'external' && o.application_url ? (
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Applications for this opportunity are completed on the organisation&apos;s own website. Opening the link does not submit an application.
                        </p>
                        <a href={o.application_url} target="_blank" rel="noopener noreferrer"
                           className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline dark:text-blue-400">
                          Go to application page <ExternalLink size={14} />
                        </a>
                        <ExternalClaim oppId={o.id} />
                      </div>
                    ) : o.application_method === 'internal' ? (
                      <ApplyBox oppId={o.id} />
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">No application link was provided for this opportunity.</p>
                    )}
                  </div>
                )}
              </Card>
            ))}
          </div>
          <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400">
            <span>{data.total} opportunities</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>Page {page} of {pages}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}


function ApplyBox({ oppId }: { oppId: number }) {
  const [consent, setConsent] = useState(false)
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  async function apply() {
    setBusy(true)
    try {
      const r = await api<{ message: string }>('/api/student/applications', { method: 'POST', body: JSON.stringify({ opportunity_id: oppId, consent, note: note.trim() || null }) })
      setMsg({ ok: true, text: r.message })
    } catch (e) { setMsg({ ok: false, text: e instanceof ApiError ? e.message : 'Could not submit' }) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-2 rounded-md border border-slate-200 p-3 dark:border-slate-800">
      <p className="text-xs text-slate-500 dark:text-slate-400">Apply through InternSync. Your application and CV are stored for Coordinator review; they are not sent to the organisation automatically.</p>
      <textarea aria-label="Optional note" className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-800" rows={2} maxLength={1000} placeholder="Optional note" value={note} onChange={(e) => setNote(e.target.value)} />
      <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />I consent to sharing my profile and CV with the Internship Coordinator for this application.</label>
      <Button size="sm" disabled={!consent || busy} onClick={apply}>{busy ? 'Submitting…' : 'Submit application'}</Button>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>{msg.text}</p>}
    </div>
  )
}

function ExternalClaim({ oppId }: { oppId: number }) {
  const [msg, setMsg] = useState<string | null>(null)
  async function claim() {
    try { const r = await api<{ label: string }>('/api/student/external-claims', { method: 'POST', body: JSON.stringify({ opportunity_id: oppId }) }); setMsg(r.label) } catch (e) { setMsg(e instanceof ApiError ? e.message : 'Could not record') }
  }
  return (
    <div className="mt-2">
      <Button size="sm" variant="outline" onClick={claim}>I applied on the website</Button>
      {msg && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{msg}</p>}
    </div>
  )
}
