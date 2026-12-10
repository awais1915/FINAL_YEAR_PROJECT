import { useState, type FormEvent } from 'react'
import { AlertTriangle, Briefcase, Building2, CheckSquare, Download, Plus, ShieldCheck, Upload } from 'lucide-react'
import { ConfirmDialog } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { api, ApiError, uploadWithProgress } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { MODE_LABEL, orgInitials, resolveOrgLogoUrl, type Opportunity, type Page } from '@/lib/opportunities'
import { initialParam } from '@/lib/query'

interface Org { id: number; name: string }
interface PreviewRow { row: number; errors: string[]; warnings: string[]; organisation: string | null; title: string | null; duration_weeks?: number | null }
interface Preview { total: number; valid: number; invalid?: number; rows: PreviewRow[] }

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
interface Summary { pending_review: number; needs_duration_verification: number; needs_eligibility_check?: number; student_visible: number }
const STATUS_STYLE: Record<string, string> = {
  pending_review: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  approved: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  published: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  rejected: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  closed: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  archived: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/70 dark:text-yellow-300',
}

function actionButtonClass(to: string): string | undefined {
  if (to === 'rejected') {
    return 'border-rose-300 bg-rose-600 text-white hover:bg-rose-700 dark:border-rose-800 dark:bg-rose-600 dark:hover:bg-rose-700'
  }
  if (to === 'archived') {
    return 'border-amber-300 bg-yellow-100 text-amber-900 hover:bg-yellow-200 dark:border-amber-700 dark:bg-yellow-950/70 dark:text-yellow-200 dark:hover:bg-yellow-900/70'
  }
  return undefined
}

function OrganisationBranding({ org }: { org: Opportunity['organisation'] }) {
  const [imgFailed, setImgFailed] = useState(false)
  const logoUrl = resolveOrgLogoUrl(org)
  const initials = orgInitials(org.name)

  if (logoUrl && !imgFailed) {
    return (
      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
        <img
          src={logoUrl}
          alt={`${org.name} logo`}
          className="h-full w-full object-contain"
          onError={() => setImgFailed(true)}
        />
      </div>
    )
  }

  return (
    <div
      aria-label={`${org.name} symbol`}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-xs font-bold tracking-wide text-primary dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
    >
      {initials || <Building2 size={18} />}
    </div>
  )
}

function isBulkEligible(o: Opportunity): boolean {
  return (
    (o.status === 'pending_review' || o.status === 'approved') &&
    !o.needs_duration_verification &&
    !o.needs_eligibility_check &&
    o.duration_weeks !== null &&
    o.duration_weeks >= 6 &&
    o.duration_weeks <= 8
  )
}

export function CoordinatorOpportunities() {
  const [status, setStatus] = useState(() => initialParam<string>('status', '', ['', ...Object.keys(NEXT)]))
  const [mode, setMode] = useState('')
  const [source, setSource] = useState('')
  const [q, setQ] = useState('')
  const [review, setReview] = useState(() => initialParam<string>('review', '', ['', 'duration', 'eligibility']))
  const [page, setPage] = useState(1)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [confirmState, setConfirmState] = useState<{ opp: Opportunity; to: string; message: string } | null>(null)
  const [bulkConfirm, setBulkConfirm] = useState<{ mode: 'selected' | 'all'; target: 'published' | 'approved'; count: number; message: string } | null>(null)

  const params = new URLSearchParams({ page: String(page), size: '10' })
  if (status) params.set('status', status)
  if (mode) params.set('work_mode', mode)
  if (source) params.set('source', source)
  if (q.trim()) params.set('q', q.trim())
  if (review === 'duration') params.set('duration_status', 'unverified')
  if (review === 'eligibility') params.set('eligibility', 'unconfirmed')
  const list = useApi<Page<Opportunity>>(`/api/coordinator/opportunities?${params}`)
  const summary = useApi<Summary>('/api/coordinator/opportunities/summary')
  const orgs = useApi<Page<Org>>('/api/coordinator/organisations?size=100')
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.size)) : 1

  const fail = (e: unknown) => setMsg({ ok: false, text: e instanceof ApiError ? e.message : 'Request failed' })
  const refresh = () => { list.reload(); summary.reload() }

  const pageItems = list.data?.items ?? []
  const eligibleOnPage = pageItems.filter(isBulkEligible)
  const selectedSet = new Set(selectedIds)

  function toggleSelect(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function toggleSelectPage() {
    const pageEligibleIds = eligibleOnPage.map((o) => o.id)
    const allSelected = pageEligibleIds.length > 0 && pageEligibleIds.every((id) => selectedSet.has(id))
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageEligibleIds.includes(id)))
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageEligibleIds])))
    }
  }

  async function applyStatus(o: Opportunity, to: string) {
    setBusyId(o.id)
    try {
      await api(`/api/coordinator/opportunities/${o.id}/status`, { method: 'POST', body: JSON.stringify({ status: to }) })
      setMsg({ ok: true, text: `"${o.title}" is now ${to.replace('_', ' ')}.` })
      setConfirmState(null)
      setSelectedIds((prev) => prev.filter((id) => id !== o.id))
      refresh()
    } catch (e) {
      setConfirmState(null)
      fail(e)
      refresh()
    } finally {
      setBusyId(null)
    }
  }

  async function closeAndDelete(o: Opportunity) {
    setBusyId(o.id)
    try {
      await api(`/api/coordinator/opportunities/${o.id}`, { method: 'DELETE' })
      setMsg({ ok: true, text: `"${o.title}" was closed and deleted.` })
      setConfirmState(null)
      setSelectedIds((prev) => prev.filter((id) => id !== o.id))
      refresh()
    } catch (e) {
      setConfirmState(null)
      fail(e)
      refresh()
    } finally {
      setBusyId(null)
    }
  }

  async function applyBulkStatus() {
    if (!bulkConfirm) return
    setBulkBusy(true)
    try {
      const body = bulkConfirm.mode === 'all'
        ? { approve_all_eligible: true, status: bulkConfirm.target }
        : { ids: selectedIds, status: bulkConfirm.target }
      const r = await api<{ updated: number; skipped: number; status: string }>('/api/coordinator/opportunities/bulk-status', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      const verb = bulkConfirm.target === 'published' ? 'approved and published' : 'approved'
      setMsg({
        ok: true,
        text: `${r.updated} opportunity(s) ${verb}${r.skipped ? ` (${r.skipped} ineligible skipped)` : ''}.`,
      })
      setBulkConfirm(null)
      setSelectedIds([])
      refresh()
    } catch (e) {
      setBulkConfirm(null)
      fail(e)
      refresh()
    } finally {
      setBulkBusy(false)
    }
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
          <p className="text-sm text-slate-500 dark:text-slate-400">Only verified 6–8 week internships appear here. External API listings wait for review; CSV/Excel imports publish directly after validation.</p>
        </div>
        <Button
          onClick={() => setShowForm(!showForm)}
          className="inline-flex shrink-0 items-center justify-center gap-2 self-start sm:self-auto px-4 py-2 text-sm font-medium shadow-sm"
        >
          <Plus size={16} strokeWidth={2.5} />
          <span>Add Manually</span>
        </Button>
      </div>

      {msg && <p role="status" className={`rounded-md px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'}`}>{msg.text}</p>}

      {showForm && <ManualForm orgs={orgs.data?.items ?? []} onOrgAdded={orgs.reload} onDone={(t) => { setShowForm(false); setMsg({ ok: true, text: t }); refresh() }} onError={fail} />}
      <ImportPanel onDone={(t) => { setMsg({ ok: true, text: t }); refresh(); orgs.reload() }} />

      {summary.data && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => { setStatus('pending_review'); setReview(''); setPage(1) }} className="rounded-md bg-amber-100 px-3 py-1.5 font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">{summary.data.pending_review} ready for approval</button>
            {summary.data.needs_duration_verification > 0 && (
              <button type="button" onClick={() => { setStatus('pending_review'); setReview('duration'); setPage(1) }} className="rounded-md bg-orange-100 px-3 py-1.5 font-medium text-orange-800 dark:bg-orange-950/70 dark:text-orange-300">{summary.data.needs_duration_verification} Duration Verification Required</button>
            )}
            {(summary.data.needs_eligibility_check ?? 0) > 0 && (
              <button type="button" onClick={() => { setStatus('pending_review'); setReview('eligibility'); setPage(1) }} className="rounded-md bg-violet-100 px-3 py-1.5 font-medium text-violet-800 dark:bg-violet-950/70 dark:text-violet-300">{summary.data.needs_eligibility_check} Pakistan eligibility to confirm</button>
            )}
            <span className="rounded-md bg-emerald-100 px-3 py-1.5 font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">{summary.data.student_visible} visible to students</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <>
                <span className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
                  {selectedIds.length} selected
                </span>
                <Button
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => setBulkConfirm({
                    mode: 'selected',
                    target: 'published',
                    count: selectedIds.length,
                    message: `Approve and publish the ${selectedIds.length} selected verified (6–8 week) opportunity(s) to the Student Portal?`,
                  })}
                >
                  <CheckSquare size={15} /> Approve &amp; Publish Selected ({selectedIds.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => setSelectedIds([])}
                >
                  Clear selection
                </Button>
              </>
            )}
            {summary.data.pending_review > 0 && (
              <Button
                size="sm"
                variant="outline"
                disabled={bulkBusy}
                onClick={() => setBulkConfirm({
                  mode: 'all',
                  target: 'published',
                  count: summary.data?.pending_review ?? 0,
                  message: `Approve and publish all ${summary.data?.pending_review ?? 0} pending opportunity(s) with a verified 6–8 week duration and confirmed Pakistan eligibility? Records that still need verification are skipped.`,
                })}
              >
                <CheckSquare size={15} /> Approve All Eligible ({summary.data.pending_review})
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:flex">
        <Input aria-label="Search opportunities" placeholder="Search title, organisation, domain" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        <select aria-label="Filter by status" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
          <option value="">All statuses</option>
          {Object.keys(NEXT).map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
        <select aria-label="Filter by work mode" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" value={mode} onChange={(e) => { setMode(e.target.value); setPage(1) }}>
          <option value="">All work modes</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </select>
        <select aria-label="Filter by review need" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" value={review} onChange={(e) => { setReview(e.target.value); setPage(1) }}>
          <option value="">All review states</option>
          <option value="duration">Duration Verification Required</option>
          <option value="eligibility">Pakistan eligibility not confirmed</option>
        </select>
        <select aria-label="Filter by source" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" value={source} onChange={(e) => { setSource(e.target.value); setPage(1) }}>
          <option value="">All sources</option>
          <option value="jooble">Jooble</option>
          <option value="jobicy">Jobicy</option>
          <option value="manual">Manual</option>
          <option value="csv">CSV</option>
          <option value="xlsx">Excel</option>
        </select>
      </div>

      {eligibleOnPage.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={eligibleOnPage.every((o) => selectedSet.has(o.id))}
              onChange={toggleSelectPage}
            />
            Select all {eligibleOnPage.length} eligible on this page
          </label>
        </div>
      )}

      {list.loading && <LoadingRows />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {!list.loading && !list.error && list.data?.items.length === 0 && <EmptyState title="No opportunities match these filters" hint="Run a synchronisation from External Sources, add one manually or import a CSV/Excel file." />}
      {!list.loading && !list.error && list.data && list.data.items.length > 0 && (
        <>
          <div className="space-y-3">
            {list.data.items.map((o) => {
              const eligible = isBulkEligible(o)
              const isBusy = busyId === o.id
              return (
                <Card key={o.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {eligible && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${o.title}`}
                          checked={selectedSet.has(o.id)}
                          onChange={() => toggleSelect(o.id)}
                          className="mt-2 h-4 w-4 cursor-pointer"
                        />
                      )}
                      <OrganisationBranding org={o.organisation} />
                      <div className="min-w-0">
                        <h2 className="font-bold text-slate-900 dark:text-slate-100">{o.title}</h2>
                        <p className="text-sm text-slate-600 dark:text-slate-400">
                          {o.organisation.name} · <span className="font-medium text-blue-700 dark:text-blue-300">{MODE_LABEL[o.work_mode]}</span> · source: {o.source_name}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {o.needs_duration_verification ? (
                        <Badge className="bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300"><AlertTriangle size={12} className="mr-1" />Duration Verification Required</Badge>
                      ) : (
                        <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">{o.duration_weeks} weeks verified</Badge>
                      )}
                      {o.needs_eligibility_check && (
                        <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300">Pakistan eligibility not confirmed</Badge>
                      )}
                      <Badge className="bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">{MODE_LABEL[o.work_mode]}</Badge>
                      <Badge className={STATUS_STYLE[o.status]}>{o.status.replace('_', ' ')}</Badge>
                    </div>
                  </div>
                  <dl className="mt-3 grid gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-3 dark:text-slate-400">
                    <div><dt className="inline font-medium">Duration: </dt><dd className="inline">{o.duration_weeks && !o.needs_duration_verification ? `${o.duration_weeks} weeks (verified)` : 'Not verified — hidden from students'}</dd></div>
                    <div><dt className="inline font-medium">Work Mode: </dt><dd className="inline">{MODE_LABEL[o.work_mode]}</dd></div>
                    <div><dt className="inline font-medium">Location: </dt><dd className="inline">{o.location ?? 'Not stated'}</dd></div>
                    <div><dt className="inline font-medium">Company: </dt><dd className="inline">{o.organisation.name}</dd></div>
                    <div><dt className="inline font-medium">Stipend: </dt><dd className="inline">{o.stipend ?? 'Not stated'}</dd></div>
                    <div><dt className="inline font-medium">Deadline: </dt><dd className="inline">{o.application_deadline ?? 'Not stated'}</dd></div>
                    <div><dt className="inline font-medium">Original posting: </dt><dd className="inline">{o.source_url ? <a href={o.source_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline dark:text-blue-400">Open source link</a> : 'No link'}</dd></div>
                    <div className="sm:col-span-2"><dt className="inline font-medium">Eligibility: </dt><dd className="inline">{o.eligibility_note ?? (o.eligibility_status === 'confirmed' ? 'Confirmed' : 'Not stated by the source')}</dd></div>
                    {o.attribution && <div><dt className="inline font-medium">Credit: </dt><dd className="inline">{o.attribution}</dd></div>}
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(NEXT[o.status] ?? []).map((a) => {
                      const blocked = (NEEDS_VERIFIED.has(a.to) && o.needs_duration_verification) || isBusy
                      const customCls = actionButtonClass(a.to)
                      return (
                        <Button
                          key={a.to}
                          size="sm"
                          variant={customCls ? 'outline' : a.to === 'published' || a.to === 'approved' ? 'default' : 'outline'}
                          className={customCls}
                          disabled={blocked}
                          onClick={() => changeStatus(o, a.to, a.confirm)}
                        >
                          {isBusy ? 'Updating…' : a.label}
                        </Button>
                      )
                    })}
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={openId === o.id}
                      onClick={() => setOpenId(openId === o.id ? null : o.id)}
                    >
                      {openId === o.id ? 'Hide details' : 'Review details'}
                    </Button>
                  </div>
                  {openId === o.id && (
                    <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
                      {o.duration_basis && <p className="text-xs text-slate-500"><strong>Duration evidence ({o.duration_source ?? 'not found'}):</strong> {o.duration_basis}</p>}
                      {(o.needs_duration_verification || o.needs_eligibility_check) && (
                        <VerifyPanel opp={o} onDone={(text) => { setMsg({ ok: true, text }); refresh() }} onFail={fail} />
                      )}
                      <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">{o.description ?? 'No description provided.'}</p>
                      {(o.required_skills.length > 0 || o.preferred_skills.length > 0) && (
                        <div className="flex flex-wrap gap-1.5">
                          {o.required_skills.map((s) => (
                            <Badge key={s} className="bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">{s}</Badge>
                          ))}
                          {o.preferred_skills.map((s) => (
                            <Badge key={s}>{s} (preferred)</Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              )
            })}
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
        confirmLabel={confirmState?.to === 'closed' ? 'Close only' : 'Confirm'}
        destructive={confirmState?.to === 'rejected'}
        busy={confirmState !== null && busyId === confirmState.opp.id}
        extraActionLabel={confirmState?.to === 'closed' ? 'Close and Delete' : undefined}
        extraActionDestructive
        onExtraAction={confirmState?.to === 'closed' ? () => void closeAndDelete(confirmState.opp) : undefined}
        onConfirm={() => confirmState && void applyStatus(confirmState.opp, confirmState.to)}
        onCancel={() => setConfirmState(null)}
      />
      <ConfirmDialog
        open={bulkConfirm !== null}
        title="Confirm Bulk Approval"
        message={bulkConfirm?.message ?? ''}
        confirmLabel={bulkBusy ? 'Publishing…' : `Approve & Publish (${bulkConfirm?.count ?? 0})`}
        onConfirm={() => void applyBulkStatus()}
        onCancel={() => setBulkConfirm(null)}
      />
    </div>
  )
}

function ManualForm({ orgs, onOrgAdded, onDone, onError }: { orgs: Org[]; onOrgAdded: () => void; onDone: (t: string) => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const val = (k: string) => String(f.get(k) ?? '').trim()
    if (!Number(val('organisation_id')) && val('new_org').length < 2) {
      // field-level message instead of the server's "name: String should have at least 2 characters" banner
      const el = e.currentTarget.elements.namedItem('new_org') as HTMLInputElement | null
      if (el) {
        el.setCustomValidity('Choose an existing organisation or enter a new organisation name (at least 2 characters).')
        el.reportValidity()
      }
      return
    }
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
          work_mode: val('work_mode') || 'onsite', location: val('location') || null,
          duration_weeks: val('duration_weeks') ? Number(val('duration_weeks')) : null,
          application_deadline: val('deadline') || null, application_url: val('application_url') || null,
          application_method: val('application_method') || 'external',
        }),
      })
      onDone('Verified 6–8 week opportunity saved as pending review.')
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
        <label className="text-sm">New organisation name<Input name="new_org" maxLength={200} data-label="New organisation name" onChange={(e) => e.currentTarget.setCustomValidity('')} className="mt-1" /></label>
        <label className="text-sm">Organisation website<Input name="website_url" type="url" className="mt-1" placeholder="https://" /></label>
        <label className="text-sm">Internship title *<Input name="title" required minLength={2} className="mt-1" /></label>
        <label className="text-sm">Required skills (comma separated)<Input name="required_skills" className="mt-1" /></label>
        <label className="text-sm">Work mode
          <select name="work_mode" className="mt-1 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800">
            <option value="onsite">On-site</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option>
          </select>
        </label>
        <label className="text-sm">Location<Input name="location" className="mt-1" /></label>
        <label className="text-sm">Duration (6–8 weeks required) *<Input name="duration_weeks" type="number" required min={6} max={8} defaultValue={8} className="mt-1" /></label>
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
  const [confirmPartial, setConfirmPartial] = useState(false)

  const send = (path: string) => {
    const fd = new FormData()
    fd.append('file', file as File)
    return uploadWithProgress<Preview & { created?: number; skipped?: number }>(path, fd, (pct) => setProgress(pct))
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
  async function doCommit(skipInvalid = false) {
    setStatus('uploading'); setProgress(0); setErr(null)
    try {
      const url = skipInvalid ? '/api/coordinator/import/commit?skip_invalid=true' : '/api/coordinator/import/commit'
      const r = await send(url)
      setStatus('success')
      setConfirmPartial(false)
      onDone(`Imported and published ${r.created} verified 6–8 week opportunity(s) to the Student Portal${r.skipped ? ` (${r.skipped} invalid record(s) skipped)` : ''}.`)
      setFile(null); setPreview(null)
    } catch (e) {
      setConfirmPartial(false)
      setStatus('error')
      setErr(e instanceof ApiError ? e.message : 'Import failed')
    }
  }

  const invalidCount = preview ? preview.total - preview.valid : 0

  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-semibold"><Upload size={16} /> Import from CSV / Excel</h2>
          <p className="text-xs text-slate-500">Valid 6–8 week rows are automatically approved and published to the Student Dashboard.</p>
        </div>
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
        successMessage={preview ? `Checked ${preview.total} rows (${preview.valid} valid, ${invalidCount} invalid).` : 'File processed.'}
        onRetry={() => void doPreview()}
      />
      {file && <div><Button size="sm" onClick={doPreview} disabled={status === 'uploading'}>{status === 'uploading' ? 'Checking…' : 'Check file'}</Button></div>}
      {preview && (
        <div className="space-y-2 text-sm">
          <p>{preview.valid} of {preview.total} rows are valid (6–8 week duration verified).</p>
          <div className="max-h-56 overflow-auto rounded-md border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800"><tr><th className="p-2">Row</th><th className="p-2">Opportunity</th><th className="p-2">Result</th></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.row} className="border-t border-slate-200 dark:border-slate-800">
                    <td className="p-2">{r.row}</td><td className="p-2">{r.organisation ?? '—'} · {r.title ?? '—'}{r.duration_weeks ? ` (${r.duration_weeks}w)` : ''}</td>
                    <td className="p-2">{r.errors.length ? <span className="text-rose-700 dark:text-rose-300">{r.errors.join('; ')}</span> : <span className="text-emerald-700 dark:text-emerald-300">OK — ready to publish{r.warnings.length ? ` (${r.warnings.join('; ')})` : ''}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.valid === preview.total && preview.total > 0 && (
            <Button size="sm" onClick={() => void doCommit(false)} disabled={status === 'uploading'}>
              Approve &amp; Publish {preview.total} row(s) to Student Portal
            </Button>
          )}
          {preview.valid > 0 && invalidCount > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" onClick={() => setConfirmPartial(true)} disabled={status === 'uploading'}>
                Publish {preview.valid} valid row(s) (skip {invalidCount} invalid)
              </Button>
              <span className="text-xs text-amber-700 dark:text-amber-300">
                {invalidCount} invalid row(s) will not be published. Confirm to publish the remaining {preview.valid} valid record(s).
              </span>
            </div>
          )}
          {preview.valid === 0 && (
            <p className="text-xs text-rose-600 dark:text-rose-400">No valid 6–8 week rows found. Fix the listed errors and check the file again.</p>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirmPartial}
        title="Confirm Publishing Valid Imported Opportunities"
        message={`${invalidCount} invalid record(s) were found in this file and will be skipped. Do you want to approve and publish the remaining ${preview?.valid ?? 0} valid 6–8 week opportunity(s) directly to the Student Dashboard?`}
        confirmLabel={`Confirm & Publish (${preview?.valid ?? 0})`}
        onConfirm={() => void doCommit(true)}
        onCancel={() => setConfirmPartial(false)}
      />
    </Card>
  )
}


/** Coordinator confirms what the source did not state. Both require written evidence; nothing is assumed. */
function VerifyPanel({ opp, onDone, onFail }: { opp: Opportunity; onDone: (text: string) => void; onFail: (e: unknown) => void }) {
  const [busy, setBusy] = useState(false)
  async function save(e: FormEvent<HTMLFormElement>, kind: 'duration' | 'eligibility') {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const body = kind === 'duration'
      ? { duration_weeks: Number(f.get('weeks')), duration_evidence: String(f.get('evidence') ?? '').trim() }
      : { eligibility_confirmed: true, eligibility_evidence: String(f.get('evidence') ?? '').trim() }
    setBusy(true)
    try {
      await api(`/api/coordinator/opportunities/${opp.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      onDone(kind === 'duration' ? `Duration verified for "${opp.title}".` : `Pakistan eligibility confirmed for "${opp.title}".`)
    } catch (err) {
      onFail(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {opp.needs_duration_verification && (
        <form onSubmit={(e) => save(e, 'duration')} className="space-y-2 rounded-lg border border-orange-200 bg-orange-50/50 p-3 dark:border-orange-900/50 dark:bg-orange-950/20">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-800 dark:text-orange-300"><AlertTriangle size={13} /> Verify duration</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">The source did not state a clear duration. Confirm it with the employer; only 6–8 weeks can be published.</p>
          <div className="flex gap-2">
            <Input name="weeks" type="number" min={6} max={8} required aria-label="Duration in weeks" placeholder="Weeks (6–8)" className="w-32" />
            <Input name="evidence" required minLength={5} maxLength={500} aria-label="Duration evidence" placeholder="Where you confirmed it (e.g. e-mail from HR)" />
          </div>
          <Button size="sm" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save verified duration'}</Button>
        </form>
      )}
      {opp.needs_eligibility_check && (
        <form onSubmit={(e) => save(e, 'eligibility')} className="space-y-2 rounded-lg border border-violet-200 bg-violet-50/50 p-3 dark:border-violet-900/50 dark:bg-violet-950/20">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-violet-800 dark:text-violet-300"><ShieldCheck size={13} /> Confirm Pakistan eligibility</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">The source does not say applicants from Pakistan may apply. Confirm only with evidence.</p>
          <Input name="evidence" required minLength={5} maxLength={300} aria-label="Eligibility evidence" placeholder="Evidence (e.g. listing says 'open worldwide')" />
          <Button size="sm" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Confirm eligibility'}</Button>
        </form>
      )}
    </div>
  )
}
