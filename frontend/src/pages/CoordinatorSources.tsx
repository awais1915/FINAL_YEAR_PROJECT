import { useState } from 'react'
import { ChevronDown, ExternalLink, Globe, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, selectCls } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'
import { cn } from '@/lib/utils'

interface OrgApiStatus {
  configured: boolean
  base_url_configured: boolean
  api_key_configured: boolean
  host: string | null
  organisations_path: string
  opportunities_path: string
  timeout_seconds: number
  max_retries: number
  max_pages: number
}

type Outcome = 'eligible' | 'pending_verification' | 'rejected' | 'duplicate' | 'updated' | 'failed'
interface RunStats {
  summary?: Record<Outcome | 'fetched' | 'unaccounted', number>
  skip_reasons?: Record<string, number>
  review_flags?: Record<string, number>
  fetch?: { requests?: number; raw_rows?: number; geo?: string; queries?: string[]; cross_query_duplicates?: number; endpoint?: string }
  [legacy: string]: unknown
}
interface Run { id: number; ok: boolean; fetched: number; created: number; updated: number; duplicates: number; invalid: number; error: string | null; at: string; stats?: RunStats | null }
interface Src {
  key: string; name: string; enabled: boolean; permitted: boolean; note: string | null; interval_hours: number; implemented: boolean; last_run_at: string | null
  config_status?: { configured?: boolean; has_api_key?: boolean; host?: string | null; required_env?: string[] } | null
  last_run: Run | null
}
interface RecordRow { id: string | null; title: string; outcome: Outcome; reason: string; detail?: string }

const OUTCOMES: { key: Outcome; label: string; cls: string }[] = [
  { key: 'eligible', label: 'Eligible', cls: 'text-emerald-700 dark:text-emerald-300' },
  { key: 'pending_verification', label: 'Pending verification', cls: 'text-amber-700 dark:text-amber-300' },
  { key: 'rejected', label: 'Rejected', cls: 'text-rose-600 dark:text-rose-300' },
  { key: 'duplicate', label: 'Duplicate', cls: 'text-slate-600 dark:text-slate-300' },
  { key: 'updated', label: 'Updated', cls: 'text-blue-700 dark:text-blue-300' },
  { key: 'failed', label: 'Failed', cls: 'text-rose-700 dark:text-rose-300' },
]

/** Plain-language labels for every reason code the backend records. */
const REASON: Record<string, string> = {
  verified_duration_and_eligibility: 'verified 6–8 weeks and open to Pakistan',
  duration_verification_required: 'Duration Verification Required',
  eligibility_unconfirmed: 'Pakistan eligibility not confirmed',
  type_conflict: 'title says intern, source type differs',
  internship_inferred_from_description: 'internship detected from description',
  not_internship: 'not an internship (type, title and description)',
  duration_out_of_range: 'duration outside 6–8 weeks',
  region_excludes_pakistan: 'source restricts it to regions without Pakistan',
  returned_by_more_than_one_query: 'returned by more than one query',
  already_stored_unchanged: 'already stored, unchanged',
  same_vacancy_from_other_source_or_manual: 'same vacancy already known (other source/manual)',
  concurrent_insert: 'inserted by a parallel run',
  source_facts_changed: 'source details changed',
  missing_id: 'row has no id',
  missing_title: 'row has no title',
  missing_company: 'row has no company name',
  missing_or_unsafe_url: 'missing or unsafe link',
  malformed_record: 'malformed row',
  invalid_organisation_or_opportunity_record: 'invalid organisation/opportunity row',
  // legacy keys from runs recorded before this update
  duration_unknown: 'unknown duration (old rule: rejected)',
  not_eligible: 'not open to Pakistan (old rule)',
  needs_duration_verification: 'needs duration verification',
}
const reasonText = (code: string) => code.split('+').map((c) => REASON[c] ?? c.replace(/_/g, ' ')).join(' · ')

function SummaryGrid({ run }: { run: Run }) {
  const sm = run.stats?.summary
  if (!sm) {
    // runs recorded before the per-record accounting existed
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {run.fetched} fetched · {run.created} new · {run.updated} updated · {run.duplicates} duplicates · {run.invalid} skipped
        <span className="ml-1 italic">(older run: no per-record breakdown)</span>
      </p>
    )
  }
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
      <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
        <p className="text-[11px] uppercase tracking-wide text-slate-500">Fetched</p>
        <p className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{sm.fetched}</p>
      </div>
      {OUTCOMES.map((o) => (
        <div key={o.key} className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
          <p className="text-[11px] uppercase tracking-wide text-slate-500">{o.label}</p>
          <p className={cn('text-lg font-bold tabular-nums', (sm[o.key] ?? 0) > 0 ? o.cls : 'text-slate-400')}>{sm[o.key] ?? 0}</p>
        </div>
      ))}
    </div>
  )
}

function RecordLog({ sourceKey, runId }: { sourceKey: string; runId: number }) {
  const { data, error, loading, reload } = useApi<{ records: RecordRow[]; records_truncated: boolean }>(`/api/coordinator/sources/${sourceKey}/runs/${runId}`)
  const [filter, setFilter] = useState<Outcome | ''>('')
  if (loading) return <LoadingRows rows={1} />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  const rows = data.records.filter((r) => !filter || r.outcome === filter)
  return (
    <div className="space-y-2">
      <select aria-label="Filter records by outcome" className={cn(selectCls, 'h-9 text-xs')} value={filter} onChange={(e) => setFilter(e.target.value as Outcome | '')}>
        <option value="">All outcomes ({data.records.length})</option>
        {OUTCOMES.map((o) => (
          <option key={o.key} value={o.key}>{o.label} ({data.records.filter((r) => r.outcome === o.key).length})</option>
        ))}
      </select>
      <div className="max-h-80 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full min-w-[36rem] text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            <tr><th className="px-3 py-2 font-medium">Source id</th><th className="px-3 py-2 font-medium">Title</th><th className="px-3 py-2 font-medium">Outcome</th><th className="px-3 py-2 font-medium">Reason</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r, i) => (
              <tr key={`${r.id}-${i}`} className="align-top">
                <td className="px-3 py-1.5 font-mono text-slate-500">{r.id ?? '—'}</td>
                <td className="px-3 py-1.5 text-slate-800 dark:text-slate-200">{r.title || '—'}</td>
                <td className={cn('px-3 py-1.5 font-medium', OUTCOMES.find((o) => o.key === r.outcome)?.cls)}>{OUTCOMES.find((o) => o.key === r.outcome)?.label ?? r.outcome}</td>
                <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">{reasonText(r.reason)}{r.detail ? <span className="block text-[11px] text-slate-400">{r.detail}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.records_truncated && <p className="text-[11px] text-slate-500">Only the first 1,000 records are listed; the counts above cover every record.</p>}
    </div>
  )
}

function SourceCard({ s, onPatch, onSync, onVerify, syncing }: {
  s: Src
  onPatch: (key: string, body: object, msg: string) => void
  onSync: (key: string) => void
  onVerify: () => void
  syncing: boolean
}) {
  const [showRecords, setShowRecords] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const history = useApi<{ items: Run[] }>(showHistory ? `/api/coordinator/sources/${s.key}/runs` : null)
  const run = s.last_run
  const reasons = Object.entries(run?.stats?.skip_reasons ?? {}).filter(([k]) => !k.startsWith('eligible:'))
  const meta = run?.stats?.fetch

  return (
    <Card className="space-y-4 p-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{s.name}</h2>
          <p className="mt-0.5 max-w-3xl text-xs text-slate-600 dark:text-slate-400">{s.note}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge className={s.enabled ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' : ''}>{s.enabled ? 'Enabled' : 'Disabled'}</Badge>
          {!s.implemented && <Badge>No connector</Badge>}
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={s.permitted} disabled={!s.implemented} onChange={(e) => onPatch(s.key, { permitted: e.target.checked }, 'Saved.')} />
        I reviewed this provider&apos;s terms and this use is permitted
      </label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!s.implemented || !s.permitted} onClick={() => onPatch(s.key, { enabled: !s.enabled }, s.enabled ? 'Source disabled.' : 'Source enabled.')}>
          {s.enabled ? 'Disable' : 'Enable'}
        </Button>
        {s.key === 'jooble' && <Button size="sm" variant="outline" onClick={onVerify}>Test connection (Islamabad)</Button>}
        <Button size="sm" disabled={!s.implemented || !s.enabled || syncing} onClick={() => onSync(s.key)}>
          <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Synchronising…' : 'Synchronise now'}
        </Button>
      </div>
      {s.key === 'jobicy' && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
          Source: <a href="https://jobicy.com" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline dark:text-blue-400">Jobicy <ExternalLink size={11} /></a>.
          Listings are credited to Jobicy and their apply links stay on the original Jobicy job page. Automated runs start at most once per hour and never at minute :00.
        </p>
      )}
      {s.config_status && s.key === 'jooble' && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          API key: <strong>{s.config_status.has_api_key ? 'Configured (hidden)' : 'Not set — add JOOBLE_API_KEY to backend/.env'}</strong> · Host: {s.config_status.host}
        </p>
      )}

      {run && (
        <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Last run · {fmtDateTime(run.at)} · {run.ok ? <span className="text-emerald-700 dark:text-emerald-300">completed</span> : <span className="text-rose-600">failed</span>}
            </p>
            {meta?.requests !== undefined && (
              <p className="text-[11px] text-slate-500">
                {meta.requests} request{meta.requests === 1 ? '' : 's'}{meta.geo ? ` · geo=${meta.geo}` : ''}{meta.queries ? ` · ${meta.queries.join(', ')}` : ''}
              </p>
            )}
          </div>
          {run.ok ? <SummaryGrid run={run} /> : <p className="text-xs text-rose-600">{run.error}</p>}
          {run.ok && run.stats?.summary && run.stats.summary.unaccounted !== 0 && (
            <p className="text-xs font-medium text-rose-600">{run.stats.summary.unaccounted} fetched rows have no recorded outcome. Check the server log.</p>
          )}
          {reasons.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">Reason breakdown</p>
              <ul className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                {reasons.map(([k, v]) => {
                  const [outcome, code] = k.split(':')
                  const o = OUTCOMES.find((x) => x.key === outcome)
                  return (
                    <li key={k} className="flex items-baseline justify-between gap-3 border-b border-dashed border-slate-100 py-1 dark:border-slate-800">
                      <span className="text-slate-600 dark:text-slate-300"><span className={cn('font-medium', o?.cls)}>{o?.label ?? outcome}</span> · {reasonText(code ?? '')}</span>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{v}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {run.ok && run.stats?.summary && (
              <Button size="sm" variant="outline" aria-expanded={showRecords} onClick={() => setShowRecords((v) => !v)}>
                <ChevronDown size={14} className={cn('transition', showRecords && 'rotate-180')} /> {showRecords ? 'Hide' : 'Show'} every record
              </Button>
            )}
            <Button size="sm" variant="outline" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
              <ChevronDown size={14} className={cn('transition', showHistory && 'rotate-180')} /> Run history
            </Button>
          </div>
          {showRecords && <RecordLog sourceKey={s.key} runId={run.id} />}
          {showHistory && (
            history.loading ? <LoadingRows rows={1} /> : history.error ? <ErrorBox message={history.error} onRetry={history.reload} /> : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[40rem] text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    <tr>{['When', 'Fetched', ...OUTCOMES.map((o) => o.label)].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {history.data?.items.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{fmtDateTime(r.at)}{!r.ok && <span className="ml-1 text-rose-600">failed</span>}</td>
                        <td className="px-3 py-1.5 tabular-nums">{r.fetched}</td>
                        {OUTCOMES.map((o) => <td key={o.key} className="px-3 py-1.5 tabular-nums">{r.stats?.summary ? r.stats.summary[o.key] ?? 0 : '—'}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      )}
    </Card>
  )
}

export function CoordinatorSources() {
  const { data, error, loading, reload } = useApi<{ items: Src[]; org_api?: OrgApiStatus }>('/api/coordinator/sources')
  const flash = useFlash()
  const [syncing, setSyncing] = useState<string | null>(null)
  const patch = async (key: string, body: object, msg: string) => {
    try { await api(`/api/coordinator/sources/${key}`, { method: 'PATCH', body: JSON.stringify(body) }); flash.ok(msg); reload() } catch (e) { flash.fail(e) }
  }
  async function verifyJooble() {
    try {
      const r = await api<{ ok: boolean; http_status: number | null; total_count: number; returned_jobs: number; host: string | null; error: string | null }>('/api/coordinator/sources/jooble/verify', { method: 'POST' })
      if (r.ok) flash.ok(`Jooble (${r.host}) verified (HTTP ${r.http_status}): ${r.total_count} total results for "internship" in Islamabad (${r.returned_jobs} returned on page 1).`)
      else flash.fail(new Error(r.error ?? `Verification failed (HTTP ${r.http_status ?? 'none'})`))
    } catch (e) { flash.fail(e) }
  }
  async function sync(key: string) {
    setSyncing(key)
    try {
      const r = await api<Run>(`/api/coordinator/sources/${key}/sync`, { method: 'POST' })
      const sm = r.stats?.summary
      if (r.ok && sm) flash.ok(`Fetched ${sm.fetched}: ${sm.eligible} eligible, ${sm.pending_verification} pending verification, ${sm.rejected} rejected, ${sm.duplicate} duplicates, ${sm.updated} updated, ${sm.failed} failed. New records are in Internship Opportunities (review queue).`)
      else if (r.ok) flash.ok(`Fetched ${r.fetched}: ${r.created} new, ${r.updated} updated, ${r.duplicates} duplicates, ${r.invalid} skipped.`)
      else flash.fail(new Error(r.error ?? 'Synchronisation failed'))
      reload()
    } catch (e) { flash.fail(e) } finally { setSyncing(null) }
  }
  return (
    <div className="space-y-6">
      <PageHeader icon={<Globe className="text-primary dark:text-blue-400" size={24} />} title="External Opportunity Sources" hint="Every fetched listing gets one recorded outcome and reason. Kept listings go to the review queue; nothing is published automatically." />
      <Flash flash={flash} />
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.org_api && (
        <Card className="space-y-2 border-blue-200 bg-blue-50/40 p-4 text-sm dark:border-blue-900/50 dark:bg-blue-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Partner Organisation API Adapter (`ORG_API_*`)</h2>
            <Pill value={data.org_api.configured ? 'completed' : 'pending_review'} />
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Status: <strong>{data.org_api.configured ? `Ready (${data.org_api.host})` : 'Waiting for ORG_API_BASE_URL in backend/.env'}</strong> ·
            API Key: <strong>{data.org_api.api_key_configured ? 'Configured (masked)' : 'Not set'}</strong> ·
            Endpoints: <code>{data.org_api.organisations_path}</code> &amp; <code>{data.org_api.opportunities_path}</code> ·
            Timeout: {data.org_api.timeout_seconds}s · Max Retries: {data.org_api.max_retries}
          </p>
        </Card>
      )}
      {data?.items.map((s) => (
        <SourceCard key={s.key} s={s} onPatch={patch} onSync={sync} onVerify={verifyJooble} syncing={syncing === s.key} />
      ))}
      <Card className="p-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
        <p className="mb-1 font-semibold text-slate-800 dark:text-slate-200">Policy</p>
        Automatically rejected: confirmed non-internships, confirmed durations outside 6–8 weeks, and listings the source restricts to regions
        without Pakistan. Kept for review: internships with an unknown duration (<strong>Duration Verification Required</strong>; they can never be
        published until you confirm 6–8 weeks) and listings whose Pakistan eligibility is not confirmed. Previously fetched records are never deleted.
        Scheduled runs: set <code>SYNC_SCHEDULER_ENABLED=true</code> or run <code>python -m app.services.sync</code> from Task Scheduler — only after a
        manual run looks right.
      </Card>
    </div>
  )
}
