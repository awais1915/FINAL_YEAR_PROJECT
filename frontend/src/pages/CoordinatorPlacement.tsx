import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, Pager, PageHeader, Pill, selectCls } from '@/components/common'
import { api, downloadFile } from '@/lib/api'
import { fmtDate, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'

interface App { id: number; status: string; next_actions: string[]; student: { name: string }; opportunity: { title: string; organisation: string } }
interface Placement { id: number; status: string; student: { name: string; reg_no: string }; offer: { id: number; role_title: string; organisation_name: string; source: string; has_letter: boolean; start_date: string | null; end_date: string | null }; note: string | null }

const COORD_STEPS = ['forwarded', 'under_review', 'shortlisted', 'interview_scheduled', 'offer_received', 'rejected', 'expired']

export function CoordinatorPlacement() {
  const [tab, setTab] = useState<'placements' | 'applications'>('placements')
  const flash = useFlash()
  return (
    <div className="space-y-6">
      <PageHeader icon={<Sparkles className="text-primary dark:text-blue-400" size={24} />} title="Placement Workspace" hint="Review applications, record offers and verify placements. An uploaded letter is never treated as a placement." />
      <Flash flash={flash} />
      <div className="flex gap-2">{(['placements', 'applications'] as const).map((t) => <Button key={t} size="sm" variant={tab === t ? 'default' : 'outline'} onClick={() => setTab(t)}>{label(t)}</Button>)}</div>
      {tab === 'placements' ? <Placements flash={flash} /> : <Applications flash={flash} />}
    </div>
  )
}

function Placements({ flash }: { flash: FlashState }) {
  const [status, setStatus] = useState('offer_uploaded')
  const { data, error, loading, reload } = useApi<{ items: Placement[] }>(`/api/coordinator/placements${status ? `?status=${status}` : ''}`)
  async function act(id: number, action: 'verify' | 'approve' | 'cancel') {
    let note: string | null = null
    if (action === 'cancel') { note = window.prompt('Reason for cancelling (required):'); if (!note || !note.trim()) return }
    else if (!window.confirm(action === 'verify' ? 'Verify this placement? The student will count as placed.' : 'Mark as officially approved?')) return
    try { await api(`/api/coordinator/placements/${id}/${action}`, { method: 'POST', body: JSON.stringify({ note }) }); flash.ok(`Placement ${action === 'cancel' ? 'cancelled' : action === 'verify' ? 'verified' : 'approved'}.`); reload() } catch (e) { flash.fail(e) }
  }
  return (
    <section className="space-y-3">
      <select aria-label="Placement status" className={selectCls} value={status} onChange={(e) => setStatus(e.target.value)}><option value="offer_uploaded">Awaiting verification</option><option value="verified">Verified</option><option value="officially_approved">Officially approved</option><option value="cancelled">Cancelled</option><option value="">All</option></select>
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && <EmptyState title="Nothing here" hint="Students appear after they accept an offer." />}
      {data?.items.map((p) => (
        <Card key={p.id} className="space-y-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{p.student.name} <span className="font-normal text-slate-500">({p.student.reg_no})</span></p><p>{p.offer.role_title} at {p.offer.organisation_name}</p><p className="text-xs text-slate-500">{p.offer.source === 'self_found' ? 'Self-found' : 'Via application'} · {fmtDate(p.offer.start_date)} to {fmtDate(p.offer.end_date)}</p></div><Pill value={p.status} /></div>
          {p.note && <p className="text-xs text-slate-500">Note: {p.note}</p>}
          <div className="flex flex-wrap gap-2">
            {p.offer.has_letter && <Button size="sm" variant="outline" onClick={() => downloadFile(`/api/offers/${p.offer.id}/letter`, `offer-letter-${p.offer.id}`).catch(flash.fail)}>View letter</Button>}
            {p.status === 'offer_uploaded' && <Button size="sm" onClick={() => act(p.id, 'verify')}>Verify</Button>}
            {p.status === 'verified' && <Button size="sm" onClick={() => act(p.id, 'approve')}>Officially approve</Button>}
            {p.status !== 'cancelled' && <Button size="sm" variant="outline" onClick={() => act(p.id, 'cancel')}>Cancel</Button>}
          </div>
        </Card>))}
    </section>
  )
}

function Applications({ flash }: { flash: FlashState }) {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const { data, error, loading, reload } = useApi<{ total: number; size: number; items: App[] }>(`/api/coordinator/applications?page=${page}${status ? `&status=${status}` : ''}`)
  async function move(a: App, to: string) {
    let body: Record<string, unknown> = { status: to }
    if (to === 'offer_received') { const role = window.prompt('Offer role title (leave blank to use the opportunity title):', a.opportunity.title); if (role === null) return; body = { ...body, role_title: role.trim() || null } }
    else if (!window.confirm(`Move this application to "${label(to)}"?`)) return
    try { await api(`/api/coordinator/applications/${a.id}/status`, { method: 'POST', body: JSON.stringify(body) }); flash.ok('Application updated and the student notified.'); reload() } catch (e) { flash.fail(e) }
  }
  return (
    <section className="space-y-3">
      <select aria-label="Application status" className={selectCls} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}><option value="">All statuses</option>{['submitted', 'forwarded', 'under_review', 'shortlisted', 'interview_scheduled', 'offer_received', 'offer_accepted', 'offer_declined', 'rejected', 'withdrawn', 'expired'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && <EmptyState title="No applications" hint="Internal applications from students appear here." />}
      {data?.items.map((a) => (
        <Card key={a.id} className="space-y-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{a.student.name}</p><p>{a.opportunity.title} · {a.opportunity.organisation}</p></div><Pill value={a.status} /></div>
          <div className="flex flex-wrap gap-2">{a.next_actions.filter((n) => COORD_STEPS.includes(n)).map((n) => <Button key={n} size="sm" variant={n === 'rejected' ? 'outline' : 'default'} onClick={() => move(a, n)}>{label(n)}</Button>)}</div>
        </Card>))}
      {data && <Pager page={page} total={data.total} size={data.size} onPage={setPage} />}
    </section>
  )
}
