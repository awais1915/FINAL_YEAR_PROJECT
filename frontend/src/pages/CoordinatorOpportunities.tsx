import { useState, type FormEvent } from 'react'
import { Briefcase, Download, Plus, Upload } from 'lucide-react'
import { ConfirmDialog } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { api, ApiError, uploadWithProgress } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { MODE_LABEL, type Opportunity, type Page } from '@/lib/opportunities'

interface Org { id: number; name: string }
interface PreviewRow { row: number; errors: string[]; warnings: string[]; organisation: string | null; title: string | null }
interface Preview { total: number; valid: number; rows: PreviewRow[] }

// Allowed next statuses mirror the backend lifecycle (the backend is the authority and re-checks every change).
const NEXT: Record<string, { to: string; label: string; confirm?: string }[]> = {
  pending_review: [
    { to: 'published', label: 'Approve & publish' },
    { to: 'approved', label: 'Approve only' },
    { to: 'rejected', label: 'Reject', confirm: 'Reject this opportunity?' },
    { to: 'archived', label: 'Archive', confirm: 'Archive this opportunity?' },
  ],
  approved: [{ to: 'published', label: 'Publish to students' }, { to: 'rejected', label: 'Reject', confirm: 'Reject this opportunity?' }, { to: 'archived', label: 'Archive', confirm: 'Archive this opportunity?' }],
  published: [{ to: 'closed', label: 'Close', confirm: 'Close this opportunity? Students will no longer see it.' }, { to: 'archived', label: 'Archive', confirm: 'Archive this opportunity?' }],
  closed: [{ to: 'published', label: 'Reopen' }, { to: 'archived', label: 'Archive', confirm: 'Archive this opportunity?' }],
  rejected: [{ to: 'pending_review', label: 'Send back to review' }, { to: 'archived', label: 'Archive', confirm: 'Archive this opportunity?' }],
  archived: [],
}
const NEEDS_VERIFIED = new Set(['approved', 'published'])
interface Summary { pending_review: number; needs_duration_verification: number; student_visible: number }
const STATUS_STYLE: Record<string, string> = {
  pending_review: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  approved: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  published: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  rejected: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
}

export function CoordinatorOpportunities() {
  const [status, setStatus] = useState('')
  const [durationFilter, setDurationFilter] = useState('')
  const [source, setSource] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const [confirmState, setConfirmState] = useState<{ opp: Opportunity; to: string; message: string } | null>(null)
  const params = new URLSearchParams({ page: String(page), size: '10' })
  if (status) params.set('status', status)
  if (durationFilter) params.set('duration_status', durationFilter)
  if (source) params.set('source', source)
  if (q.trim()) params.set('q', q.trim())
  const list = useApi<Page<Opportunity>>(`/api/coordinator/opportunities?${params}`)
  const summary = useApi<Summary>('/api/coordinator/opportunities/summary')
  const orgs = useApi<Page<Org>>('/api/coordinator/organisations?size=100')
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.size)) : 1

  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof ApiError ? e.message : 'Request failed' })
  const refresh = () => { list.reload(); summary.reload() }

  async function applyStatus(o: Opportunity, to: string) {
    try {
      if (o.status === 'pending_review' && to === 'published') {
        await api(`/api/coordinator/opportunities/${o.id}/status`, { method: 'POST', body: JSON.stringify({ status: 'approved' }) })
      }
      await api(`/api/coordinator/opportunities/${o.id}/status`, { method: 'POST', body: JSON.stringify({ status: to }) })
      setMsg({ ok: true, text: `"${o.title}" is now ${to.replace('_', ' ')}.` })
      setConfirmState(null)
      refresh()
    } catch (e) { setConfirmState(null); fail(e); refresh() }
  }

  async function verifyDuration(o: Opportunity, weeks: number, evidence: string) {
    try {
      await api(`/api/coordinator/opportunities/${o.id}`, { method: 'PATCH', body: JSON.stringify({ duration_weeks: weeks, duration_evidence: evidence || null }) })
      setMsg({ ok: true, text: `Duration of "${o.title}" confirmed as ${weeks} weeks.` })
      refresh()
    } catch (e) { fail(e) }
  }

  function changeStatus(o: Opportunity, to: string, confirm?: string) {
    if (confirm) {
      setConfirmState({ opp: o, to, message: confirm })
      return
    }
    void applyStatus(o, to)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-100">
            <Briefcase className="text-primary dark:text-blue-400" size={24} /> Internship Opportunities
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">New and imported records stay in review until you approve and publish them.</p>
        </div>
        <Button onClick={() => setShowForm(!showForm)}><Plus size={16} /> Add manually</Button>
      </div>

      {msg && <p role="status" className={`rounded-md px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'}`}>{msg.text}</p>}

      {showForm && <ManualForm orgs={orgs.data?.items ?? []} onOrgAdded={orgs.reload} onDone={(t) => { setShowForm(false); setMsg({ ok: true, text: t }); list.reload() }} onError={fail} />}
      <ImportPanel onDone={(t) => { setMsg({ ok: true, text: t }); list.reload(); orgs.reload() }} />

      {summary.data && (
        <div className="flex flex-wrap gap-3 text-sm">
          <button type="button" onClick={() => { setStatus('pending_review'); setPage(1) }} className="rounded-md bg-amber-100 px-3 py-1.5 font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">{summary.data.pending_review} pending review</button>
          <button type="button" onClick={() => { setStatus(''); setDurationFilter('unverified'); setPage(1) }} className="rounded-md bg-rose-100 px-3 py-1.5 font-medium text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">{summary.data.needs_duration_verification} need duration verification</button>
          <span className="rounded-md bg-emerald-100 px-3 py-1.5 font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">{summary.data.student_visible} visible to students</span>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <Input aria-label="Search opportunities" placeholder="Search title, organisation, domain" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        <select aria-label="Filter by status" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
          <option value="">All statuses</option>
          {Object.keys(NEXT).map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
        <select aria-label="Filter by duration" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" value={durationFilter} onChange={(e) => { setDurationFilter(e.target.value); setPage(1) }}>
          <option value="">Any duration status</option>
          <option value="verified">Duration verified (6-8 weeks)</option>
          <option value="unverified">Duration Verification Required</option>
        </select>
        <select aria-label="Filter by source" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" value={source} onChange={(e) => { setSource(e.target.value); setPage(1) }}>
          <option value="">All sources</option>
          <option value="jooble">Jooble</option>
          <option value="jobicy">Jobicy</option>
          <option value="org_api">Organisation API</option>
          <option value="manual">Manual</option>
          <option value="csv">CSV</option>
          <option value="xlsx">Excel</option>
        </select>
      </div>

      {list.loading && <LoadingRows />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {!list.loading && !list.error && list.data?.items.length === 0 && <EmptyState title="No opportunities found" hint="Run a synchronisation from External Sources, add one manually or import a CSV/Excel file." />}
      {!list.loading && !list.error && list.data && list.data.items.length > 0 && (
        <>
          <div className="space-y-3">
            {list.data.items.map((o) => (
              <Card key={o.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-bold text-slate-900 dark:text-slate-100">{o.title}</h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">{o.organisation.name} · {MODE_LABEL[o.work_mode]} · source: {o.source_name}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {o.needs_duration_verification
                      ? <Badge className="bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">Duration Verification Required</Badge>
                      : <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">{o.duration_weeks} weeks verified</Badge>}
                    <Badge className={STATUS_STYLE[o.status]}>{o.status.replace('_', ' ')}</Badge>
                  </div>
                </div>
                <dl className="mt-3 grid gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-3 dark:text-slate-400">
                  <div><dt className="inline font-medium">Duration: </dt><dd className="inline">{o.duration_weeks ? `${o.duration_weeks} weeks` : 'Not verified'}</dd></div>
                  <div><dt className="inline font-medium">Location: </dt><dd className="inline">{o.location ?? 'Not stated'}</dd></div>
                  <div><dt className="inline font-medium">Company: </dt><dd className="inline">{o.organisation.name}</dd></div>
                  <div><dt className="inline font-medium">Stipend: </dt><dd className="inline">{o.stipend ?? 'Not stated'}</dd></div>
                  <div><dt className="inline font-medium">Deadline: </dt><dd className="inline">{o.application_deadline ?? 'Not stated'}</dd></div>
                  <div><dt className="inline font-medium">Original posting: </dt><dd className="inline">{o.source_url ? <a href={o.source_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline dark:text-blue-400">Open source link</a> : 'No link'}</dd></div>
                  <div className="sm:col-span-2 lg:col-span-3"><dt className="inline font-medium">Eligibility: </dt><dd className="inline">{o.eligibility_status === 'confirmed' && o.eligibility_note ? o.eligibility_note : 'Not stated by the source'}</dd></div>
                </dl>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(NEXT[o.status] ?? []).map((a) => {
                    const blocked = NEEDS_VERIFIED.has(a.to) && o.needs_duration_verification
                    return <Button key={a.to} size="sm" variant={a.to === 'published' || a.to === 'approved' ? 'default' : 'outline'} disabled={blocked} title={blocked ? 'Verify the 6-8 week duration first' : undefined} onClick={() => changeStatus(o, a.to, a.confirm)}>{a.label}</Button>
                  })}
                  <Button size="sm" variant="outline" aria-expanded={openId === o.id} onClick={() => setOpenId(openId === o.id ? null : o.id)}>{openId === o.id ? 'Hide details' : 'Review details'}</Button>
                </div>
                {openId === o.id && (
                  <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
                    {o.duration_basis && <p className="text-xs text-slate-500"><strong>Duration evidence ({o.duration_source}):</strong> {o.duration_basis}</p>}
                    <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">{o.description ?? 'No description provided.'}</p>
                    {o.needs_duration_verification && o.status !== 'archived' && <VerifyDuration onSubmit={(w, ev) => verifyDuration(o, w, ev)} />}
                  </div>
                )}
              </Card>
            ))}
          </div>
          <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400">
            <span>{list.data.total} records</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>Page {page} of {pages}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        </>
      )}
      <ConfirmDialog
        open={confirmState !== null}
        title="Confirm Opportunity Status Change"
        message={confirmState?.message ?? ''}
        confirmLabel="Confirm"
        destructive={confirmState?.to === 'rejected'}
        onConfirm={() => confirmState && void applyStatus(confirmState.opp, confirmState.to)}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  )
}

function VerifyDuration({ onSubmit }: { onSubmit: (weeks: number, evidence: string) => void }) {
  const [weeks, setWeeks] = useState('')
  const [evidence, setEvidence] = useState('')
  const w = Number(weeks)
  const ok = Number.isInteger(w) && w >= 6 && w <= 8
  return (
    <div className="space-y-2 rounded-md border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-900/50 dark:bg-rose-950/20">
      <p className="text-xs text-slate-700 dark:text-slate-300">The duration could not be confirmed from the source. Only 6-8 week internships can be approved. Check the original posting or ask the organisation, then record what you found.</p>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Verified duration in weeks" type="number" min={6} max={8} placeholder="Weeks (6-8)" className="w-36" value={weeks} onChange={(e) => setWeeks(e.target.value)} />
        <Input aria-label="Where did you verify the duration" placeholder="Evidence, e.g. employer e-mail 12 Aug" className="min-w-64 flex-1" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
        <Button size="sm" disabled={!ok || evidence.trim().length < 3} onClick={() => onSubmit(w, evidence.trim())}>Confirm duration</Button>
      </div>
    </div>
  )
}

function ManualForm({ orgs, onOrgAdded, onDone, onError }: { orgs: Org[]; onOrgAdded: () => void; onDone: (t: string) => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const val = (k: string) => String(f.get(k) ?? '').trim()
    setBusy(true)
    try {
      let orgId = Number(val('organisation_id'))
      if (!orgId) {
        const created = await api<{ id: number }>('/api/coordinator/organisations', { method: 'POST', body: JSON.stringify({ name: val('new_org'), website_url: val('website_url') || null }) })
        orgId = created.id
        onOrgAdded()
      }
      await api('/api/coordinator/opportunities', {
        method: 'POST',
        body: JSON.stringify({
          organisation_id: orgId, title: val('title'), description: val('description') || null,
          required_skills: val('required_skills').split(/[;,]/).map((s) => s.trim()).filter(Boolean),
          work_mode: val('work_mode') || 'unknown', location: val('location') || null,
          duration_weeks: val('duration_weeks') ? Number(val('duration_weeks')) : null,
          application_deadline: val('deadline') || null, application_url: val('application_url') || null,
          application_method: val('application_method') || 'external',
        }),
      })
      onDone('Opportunity saved as pending review.')
    } catch (err) { onError(err) } finally { setBusy(false) }
  }
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Existing organisation
          <select name="organisation_id" className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800">
            <option value="">— or add a new one below —</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label className="text-sm">New organisation name<Input name="new_org" className="mt-1" /></label>
        <label className="text-sm">Organisation website<Input name="website_url" type="url" className="mt-1" placeholder="https://" /></label>
        <label className="text-sm">Internship title *<Input name="title" required minLength={2} className="mt-1" /></label>
        <label className="text-sm">Required skills (comma separated)<Input name="required_skills" className="mt-1" /></label>
        <label className="text-sm">Work mode
          <select name="work_mode" className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800">
            <option value="unknown">Not stated</option><option value="onsite">On-site</option><option value="remote">Virtual</option><option value="hybrid">Hybrid</option>
          </select>
        </label>
        <label className="text-sm">Location<Input name="location" className="mt-1" /></label>
        <label className="text-sm">Duration (weeks)<Input name="duration_weeks" type="number" min={1} max={52} className="mt-1" /></label>
        <label className="text-sm">Application deadline<Input name="deadline" type="date" className="mt-1" /></label>
        <label className="text-sm">How do students apply?
          <select name="application_method" className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800">
            <option value="external">On the organisation&apos;s website (link below)</option><option value="internal">Through InternSync (stored for Coordinator review)</option>
          </select></label>
        <label className="text-sm">Application link (for website applications)<Input name="application_url" type="url" className="mt-1" placeholder="https://" /></label>
        <label className="text-sm sm:col-span-2">Description<textarea name="description" rows={3} maxLength={5000} className="mt-1 w-full rounded-md border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800" /></label>
        <div className="sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save for review'}</Button></div>
      </form>
    </Card>
  )
}

function ImportPanel({ onDone }: { onDone: (t: string) => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [status, setStatus] = useState<UploadStatus>('idle')
  const [progress, setProgress] = useState(0)

  const send = (path: string) => {
    const fd = new FormData()
    fd.append('file', file as File)
    return uploadWithProgress<Preview & { created?: number }>(path, fd, (pct) => setProgress(pct))
  }

  async function downloadTemplate() {
    const t = await api<{ filename: string; csv: string }>('/api/coordinator/import/template')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([t.csv], { type: 'text/csv' }))
    a.download = t.filename
    a.click()
    URL.revokeObjectURL(a.href)
  }
  async function doPreview() {
    setStatus('uploading'); setProgress(0); setErr(null)
    try {
      setPreview(await send('/api/coordinator/import/preview'))
      setStatus('success')
    } catch (e) {
      setPreview(null)
      setStatus('error')
      setErr(e instanceof ApiError ? e.message : 'Preview failed')
    }
  }
  async function doCommit() {
    setStatus('uploading'); setProgress(0); setErr(null)
    try {
      const r = await send('/api/coordinator/import/commit')
      setStatus('success')
      onDone(`Imported ${r.created} opportunities as pending review.`)
      setFile(null); setPreview(null)
    } catch (e) {
      setStatus('error')
      setErr(e instanceof ApiError ? e.message : 'Import failed')
    }
  }

  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Upload size={16} /> Import from CSV / Excel</h2>
        <Button variant="outline" size="sm" onClick={downloadTemplate}><Download size={14} /> Template</Button>
      </div>
      <FileUpload
        label="Opportunities spreadsheet (CSV or Excel)"
        ariaLabel="Import file"
        accept=".csv,.xlsx"
        allowedExtensions={['csv', 'xlsx']}
        maxSizeMB={2}
        file={file}
        onFileSelect={(f) => {
          setFile(f)
          setPreview(null)
          setErr(null)
          setStatus('idle')
          setProgress(0)
        }}
        status={status}
        progress={progress}
        errorMessage={err}
        successMessage={preview ? `Checked ${preview.total} rows (${preview.valid} valid).` : 'File processed.'}
        onRetry={() => void doPreview()}
      />
      {file && <div><Button size="sm" onClick={doPreview} disabled={status === 'uploading'}>{status === 'uploading' ? 'Checking…' : 'Check file'}</Button></div>}
      {preview && (
        <div className="space-y-2 text-sm">
          <p>{preview.valid} of {preview.total} rows are valid.</p>
          <div className="max-h-56 overflow-auto rounded-md border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800"><tr><th className="p-2">Row</th><th className="p-2">Opportunity</th><th className="p-2">Result</th></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.row} className="border-t border-slate-200 dark:border-slate-800">
                    <td className="p-2">{r.row}</td><td className="p-2">{r.organisation ?? '—'} · {r.title ?? '—'}</td>
                    <td className="p-2">{r.errors.length ? <span className="text-rose-700 dark:text-rose-300">{r.errors.join('; ')}</span> : <span className="text-emerald-700 dark:text-emerald-300">OK{r.warnings.length ? ` (${r.warnings.join('; ')})` : ''}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.valid === preview.total && preview.total > 0
            ? <Button size="sm" onClick={doCommit} disabled={status === 'uploading'}>Import {preview.total} rows for review</Button>
            : <p className="text-xs text-slate-500">Fix the listed rows and check the file again. Nothing is imported unless every row is valid.</p>}
        </div>
      )}
    </Card>
  )
}
