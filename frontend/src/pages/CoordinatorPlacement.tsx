import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { ConfirmDialog, PromptDialog } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, Pager, PageHeader, Pill, selectCls } from '@/components/common'
import { api, downloadFile } from '@/lib/api'
import { fmtDate, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'

interface App {
  id: number
  status: string
  next_actions: string[]
  student: { name: string }
  opportunity: { title: string; organisation: string }
}
interface Placement {
  id: number
  status: string
  student: { name: string; reg_no: string }
  offer: {
    id: number
    role_title: string
    organisation_name: string
    source: string
    has_letter: boolean
    start_date: string | null
    end_date: string | null
  }
  note: string | null
}

const COORD_STEPS = ['forwarded', 'under_review', 'shortlisted', 'interview_scheduled', 'offer_received', 'rejected', 'expired']

export function CoordinatorPlacement() {
  const [tab, setTab] = useState<'placements' | 'applications'>('placements')
  const flash = useFlash()
  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Sparkles className="text-primary dark:text-blue-400" size={24} />}
        title="Placement Workspace"
        hint="Review applications, record offers and verify placements. An uploaded letter is never treated as a placement."
      />
      <Flash flash={flash} />
      <div className="flex gap-2">
        {(['placements', 'applications'] as const).map((t) => (
          <Button key={t} size="sm" variant={tab === t ? 'default' : 'outline'} onClick={() => setTab(t)}>
            {label(t)}
          </Button>
        ))}
      </div>
      {tab === 'placements' ? <Placements flash={flash} /> : <Applications flash={flash} />}
    </div>
  )
}

function Placements({ flash }: { flash: FlashState }) {
  const [status, setStatus] = useState('offer_uploaded')
  const [confirmAct, setConfirmAct] = useState<{ id: number; action: 'verify' | 'approve' } | null>(null)
  const [cancelId, setCancelId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const { data, error, loading, reload } = useApi<{ items: Placement[] }>(
    `/api/coordinator/placements${status ? `?status=${status}` : ''}`
  )

  async function runAction(id: number, action: 'verify' | 'approve' | 'cancel', note: string | null) {
    setBusy(true)
    try {
      await api(`/api/coordinator/placements/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      })
      flash.ok(`Placement ${action === 'cancel' ? 'cancelled' : action === 'verify' ? 'verified' : 'approved'}.`)
      setConfirmAct(null)
      setCancelId(null)
      reload()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3">
      <select
        aria-label="Placement status"
        className={selectCls}
        value={status}
        onChange={(e) => setStatus(e.target.value)}
      >
        <option value="offer_uploaded">Awaiting verification</option>
        <option value="verified">Verified</option>
        <option value="officially_approved">Officially approved</option>
        <option value="cancelled">Cancelled</option>
        <option value="">All</option>
      </select>
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && <EmptyState title="Nothing here" hint="Students appear after they accept an offer." />}
      {data?.items.map((p) => (
        <Card key={p.id} className="space-y-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">
                {p.student.name} <span className="font-normal text-slate-500">({p.student.reg_no})</span>
              </p>
              <p>
                {p.offer.role_title} at {p.offer.organisation_name}
              </p>
              <p className="text-xs text-slate-500">
                {p.offer.source === 'self_found' ? 'Self-found' : 'Via application'} · {fmtDate(p.offer.start_date)} to{' '}
                {fmtDate(p.offer.end_date)}
              </p>
            </div>
            <Pill value={p.status} />
          </div>
          {p.note && <p className="text-xs text-slate-500">Note: {p.note}</p>}
          <div className="flex flex-wrap gap-2">
            {p.offer.has_letter && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => downloadFile(`/api/offers/${p.offer.id}/letter`, `offer-letter-${p.offer.id}`).catch(flash.fail)}
              >
                View letter
              </Button>
            )}
            {p.status === 'offer_uploaded' && (
              <Button size="sm" onClick={() => setConfirmAct({ id: p.id, action: 'verify' })}>
                Verify
              </Button>
            )}
            {p.status === 'verified' && (
              <Button size="sm" onClick={() => setConfirmAct({ id: p.id, action: 'approve' })}>
                Officially approve
              </Button>
            )}
            {p.status !== 'cancelled' && (
              <Button size="sm" variant="outline" onClick={() => setCancelId(p.id)}>
                Cancel
              </Button>
            )}
          </div>
        </Card>
      ))}

      <ConfirmDialog
        open={confirmAct !== null}
        title={confirmAct?.action === 'verify' ? 'Verify Placement' : 'Officially Approve Placement'}
        message={
          confirmAct?.action === 'verify'
            ? 'Verify this placement? The student will count as placed and weekly logs will open.'
            : 'Mark this placement as officially approved?'
        }
        confirmLabel={confirmAct?.action === 'verify' ? 'Verify Placement' : 'Approve Placement'}
        busy={busy}
        onConfirm={() => confirmAct && void runAction(confirmAct.id, confirmAct.action, null)}
        onCancel={() => setConfirmAct(null)}
      />

      <PromptDialog
        open={cancelId !== null}
        title="Cancel Placement"
        message="Provide the reason for cancelling this placement (required):"
        placeholder="Reason for cancellation"
        required
        confirmLabel="Cancel Placement"
        busy={busy}
        onConfirm={(note) => cancelId !== null && void runAction(cancelId, 'cancel', note)}
        onCancel={() => setCancelId(null)}
      />
    </section>
  )
}

function Applications({ flash }: { flash: FlashState }) {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [confirmMove, setConfirmMove] = useState<{ app: App; to: string } | null>(null)
  const [offerApp, setOfferApp] = useState<App | null>(null)
  const [busy, setBusy] = useState(false)
  const { data, error, loading, reload } = useApi<{ total: number; size: number; items: App[] }>(
    `/api/coordinator/applications?page=${page}${status ? `&status=${status}` : ''}`
  )

  async function doMove(appId: number, body: Record<string, unknown>) {
    setBusy(true)
    try {
      await api(`/api/coordinator/applications/${appId}/status`, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      flash.ok('Application updated and the student notified.')
      setConfirmMove(null)
      setOfferApp(null)
      reload()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3">
      <select
        aria-label="Application status"
        className={selectCls}
        value={status}
        onChange={(e) => {
          setStatus(e.target.value)
          setPage(1)
        }}
      >
        <option value="">All statuses</option>
        {[
          'submitted',
          'forwarded',
          'under_review',
          'shortlisted',
          'interview_scheduled',
          'offer_received',
          'offer_accepted',
          'offer_declined',
          'rejected',
          'withdrawn',
          'expired',
        ].map((s) => (
          <option key={s} value={s}>
            {label(s)}
          </option>
        ))}
      </select>
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && (
        <EmptyState title="No applications" hint="Internal applications from students appear here." />
      )}
      {data?.items.map((a) => (
        <Card key={a.id} className="space-y-2 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">{a.student.name}</p>
              <p>
                {a.opportunity.title} · {a.opportunity.organisation}
              </p>
            </div>
            <Pill value={a.status} />
          </div>
          <div className="flex flex-wrap gap-2">
            {a.next_actions
              .filter((n) => COORD_STEPS.includes(n))
              .map((n) => (
                <Button
                  key={n}
                  size="sm"
                  variant={n === 'rejected' ? 'outline' : 'default'}
                  onClick={() => (n === 'offer_received' ? setOfferApp(a) : setConfirmMove({ app: a, to: n }))}
                >
                  {label(n)}
                </Button>
              ))}
          </div>
        </Card>
      ))}
      {data && <Pager page={page} total={data.total} size={data.size} onPage={setPage} />}

      <ConfirmDialog
        open={confirmMove !== null}
        title="Update Application Status"
        message={
          confirmMove
            ? `Move ${confirmMove.app.student.name}'s application to "${label(confirmMove.to)}"?`
            : ''
        }
        confirmLabel="Update Status"
        destructive={confirmMove?.to === 'rejected'}
        busy={busy}
        onConfirm={() => confirmMove && void doMove(confirmMove.app.id, { status: confirmMove.to })}
        onCancel={() => setConfirmMove(null)}
      />

      <PromptDialog
        open={offerApp !== null}
        title="Record Offer Received"
        message="Enter the offer role title (or leave as the default opportunity title):"
        initialValue={offerApp?.opportunity.title ?? ''}
        confirmLabel="Record Offer"
        busy={busy}
        onConfirm={(roleTitle) =>
          offerApp &&
          void doMove(offerApp.id, {
            status: 'offer_received',
            role_title: roleTitle || offerApp.opportunity.title,
          })
        }
        onCancel={() => setOfferApp(null)}
      />
    </section>
  )
}
