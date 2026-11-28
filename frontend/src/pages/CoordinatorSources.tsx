import { Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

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

interface Src {
  key: string; name: string; enabled: boolean; permitted: boolean; note: string | null; interval_hours: number; implemented: boolean; last_run_at: string | null
  config_status?: { configured?: boolean; has_api_key?: boolean; host?: string | null; required_env?: string[] } | null
  last_run: { ok: boolean; fetched: number; created: number; updated: number; duplicates: number; invalid: number; error: string | null; at: string; stats?: Record<string, number> | null } | null
}

const STAT_LABEL: Record<string, string> = {
  not_internship: 'not an internship',
  duration_out_of_range: 'duration outside 6-8 weeks',
  not_eligible: 'not open to applicants from Pakistan / outside Pakistan',
  needs_duration_verification: 'new, duration verification required',
}

export function CoordinatorSources() {
  const { data, error, loading, reload } = useApi<{ items: Src[]; org_api?: OrgApiStatus }>('/api/coordinator/sources')
  const flash = useFlash()
  const patch = async (key: string, body: object, msg: string) => { try { await api(`/api/coordinator/sources/${key}`, { method: 'PATCH', body: JSON.stringify(body) }); flash.ok(msg); reload() } catch (e) { flash.fail(e) } }
  async function sync(key: string) {
    try {
      const r = await api<{ ok: boolean; fetched: number; created: number; updated: number; duplicates: number; invalid: number; error: string | null }>(`/api/coordinator/sources/${key}/sync`, { method: 'POST' })
      if (r.ok) flash.ok(`Fetched ${r.fetched}: ${r.created} new (pending review), ${r.updated} updated, ${r.duplicates} duplicates, ${r.invalid} skipped.`)
      else flash.fail(new Error(r.error ?? 'Synchronisation failed'))
      reload()
    } catch (e) { flash.fail(e) }
  }
  return (
    <div className="space-y-6">
      <PageHeader icon={<Globe className="text-primary dark:text-blue-400" size={24} />} title="External Opportunity Sources" hint="Discovered listings always go to the review queue; nothing is published automatically." />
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
        <Card key={s.key} className="space-y-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{s.name}</p><div className="flex gap-2"><Pill value={s.enabled ? 'completed' : 'cancelled'} /><span className="text-xs">{s.enabled ? 'enabled' : 'disabled'}</span></div></div>
          <p className="text-xs text-slate-600 dark:text-slate-400">{s.note}</p>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={s.permitted} disabled={!s.implemented} onChange={(e) => patch(s.key, { permitted: e.target.checked }, 'Saved.')} />I reviewed this provider&apos;s terms and this use is permitted</label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={!s.implemented || !s.permitted} onClick={() => patch(s.key, { enabled: !s.enabled }, s.enabled ? 'Source disabled.' : 'Source enabled.')}>{s.enabled ? 'Disable' : 'Enable'}</Button>
            <Button size="sm" disabled={!s.implemented || !s.enabled} onClick={() => sync(s.key)}>Synchronise now</Button>
          </div>
          {s.config_status && s.key === 'jooble' && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              API key: <strong>{s.config_status.has_api_key ? 'Configured (hidden)' : 'Not set — add JOOBLE_API_KEY to backend/.env'}</strong> · Host: {s.config_status.host}
            </p>
          )}
          {s.last_run && <p className="text-xs text-slate-500">Last run {fmtDateTime(s.last_run.at)}: {s.last_run.ok ? `${s.last_run.fetched} fetched, ${s.last_run.created} new, ${s.last_run.updated} updated, ${s.last_run.duplicates} duplicates, ${s.last_run.invalid} skipped` : `failed (${s.last_run.error})`}</p>}
          {s.last_run?.ok && s.last_run.stats && (
            <ul className="list-disc pl-5 text-xs text-slate-500">
              {Object.entries(s.last_run.stats).map(([k, v]) => <li key={k}>{v} {STAT_LABEL[k] ?? k}</li>)}
            </ul>
          )}
        </Card>))}
      <p className="text-xs text-slate-500">Strict policy: only internships lasting 6-8 weeks are stored (Islamabad/Rawalpindi first, then other Pakistani cities, then remote roles open to applicants from Pakistan). Unclear durations are marked &ldquo;Duration Verification Required&rdquo; and cannot be approved until you confirm them. Review new records in Internship Opportunities. Scheduled runs: set SYNC_SCHEDULER_ENABLED=true or run python -m app.services.sync from Task Scheduler.</p>
    </div>
  )
}
