import { ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill } from '@/components/common'
import { api, downloadFile } from '@/lib/api'
import { fmtDate, fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface App {
  id: number; status: string; opportunity: { title: string; organisation: string }; next_actions: string[]
  history: { from: string | null; to: string; note: string | null; at: string }[]
}
interface Offer {
  id: number; source: string; organisation_name: string; role_title: string; start_date: string | null; end_date: string | null
  has_letter: boolean; student_decision: string; review_status: string; review_note: string | null; placement_status: string | null
}

export function StudentApplications() {
  const apps = useApi<{ items: App[]; external_claims: { opportunity_id: number; title: string; label: string }[] }>('/api/student/applications')
  const offers = useApi<{ items: Offer[] }>('/api/student/offers')
  const placement = useApi<{ state: string }>('/api/student/placement')
  const flash = useFlash()
  const refresh = () => { apps.reload(); offers.reload(); placement.reload() }

  async function withdraw(id: number) {
    if (!window.confirm('Withdraw this application?')) return
    try { await api(`/api/student/applications/${id}/withdraw`, { method: 'POST' }); flash.ok('Application withdrawn.'); refresh() } catch (e) { flash.fail(e) }
  }
  async function decide(id: number, decision: 'accept' | 'decline') {
    if (!window.confirm(decision === 'accept' ? 'Accept this offer? The Coordinator will then verify it.' : 'Decline this offer?')) return
    try { await api(`/api/student/offers/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) }); flash.ok(decision === 'accept' ? 'Offer accepted. Waiting for Coordinator verification.' : 'Offer declined.'); refresh() } catch (e) { flash.fail(e) }
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={<ClipboardList className="text-primary dark:text-blue-400" size={24} />} title="My Applications & Offers" hint="Applications recorded here are reviewed by the Internship Coordinator." />
      <Flash flash={flash} />
      {placement.data && <Card className="flex items-center gap-3 p-4 text-sm"><span>Placement status:</span><Pill value={placement.data.state} /></Card>}

      <section className="space-y-3">
        <h2 className="font-semibold">Offers</h2>
        {offers.loading && <LoadingRows rows={1} />}
        {offers.error && <ErrorBox message={offers.error} onRetry={offers.reload} />}
        {offers.data?.items.length === 0 && <EmptyState title="No offers yet" hint="Offers recorded by the Coordinator or submitted by you appear here." />}
        {offers.data?.items.map((o) => (
          <Card key={o.id} className="space-y-2 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="font-semibold">{o.role_title} at {o.organisation_name}</p>
                <p className="text-xs text-slate-500">{o.source === 'self_found' ? 'Self-found' : 'Via application'} · {fmtDate(o.start_date)} to {fmtDate(o.end_date)}</p></div>
              <div className="flex gap-2"><Pill value={o.student_decision === 'pending' ? 'open' : o.student_decision === 'accepted' ? 'offer_accepted' : 'offer_declined'} /><Pill value={o.review_status === 'pending' ? 'offer_uploaded' : o.review_status} /></div>
            </div>
            {o.review_note && <p className="text-xs text-rose-700 dark:text-rose-300">Coordinator note: {o.review_note}</p>}
            <div className="flex flex-wrap gap-2">
              {o.has_letter && <Button size="sm" variant="outline" onClick={() => downloadFile(`/api/offers/${o.id}/letter`, `offer-letter-${o.id}`).catch(flash.fail)}>Download letter</Button>}
              {o.student_decision === 'pending' && o.review_status !== 'rejected' && <>
                <Button size="sm" onClick={() => decide(o.id, 'accept')}>Accept</Button>
                <Button size="sm" variant="outline" onClick={() => decide(o.id, 'decline')}>Decline</Button></>}
            </div>
            <p className="text-xs text-slate-500">An offer is not a placement until you accept it and the Coordinator verifies it.</p>
          </Card>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Applications through InternSync</h2>
        {apps.loading && <LoadingRows rows={2} />}
        {apps.error && <ErrorBox message={apps.error} onRetry={apps.reload} />}
        {apps.data?.items.length === 0 && <EmptyState title="No applications yet" hint="Apply from Discover Internships. External applications are completed on the organisation's website." />}
        {apps.data?.items.map((a) => (
          <Card key={a.id} className="space-y-2 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="font-semibold">{a.opportunity.title}</p><p className="text-xs text-slate-500">{a.opportunity.organisation}</p></div>
              <Pill value={a.status} />
            </div>
            <ol className="space-y-1 border-l-2 border-slate-200 pl-3 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400" aria-label="Status history">
              {a.history.map((h, i) => <li key={i}>{fmtDateTime(h.at)}: {label(h.to)}{h.note ? ` (${h.note})` : ''}</li>)}
            </ol>
            {a.next_actions.includes('withdrawn') && <Button size="sm" variant="outline" onClick={() => withdraw(a.id)}>Withdraw</Button>}
          </Card>
        ))}
        {apps.data && apps.data.external_claims.length > 0 && (
          <Card className="p-4 text-sm"><h3 className="mb-2 font-semibold">External applications you reported</h3>
            <ul className="list-disc space-y-1 pl-5">{apps.data.external_claims.map((c) => <li key={c.opportunity_id}>{c.title} <span className="text-xs text-slate-500">({c.label})</span></li>)}</ul></Card>
        )}
      </section>
    </div>
  )
}
