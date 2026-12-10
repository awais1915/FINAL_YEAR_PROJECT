import { useState } from 'react'
import { FileCheck2 } from 'lucide-react'
import { ConfirmDialog, PromptDialog } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, selectCls } from '@/components/common'
import { api, downloadFile } from '@/lib/api'
import { fmtDate } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'
import { initialParam } from '@/lib/query'

interface Placement {
  id: number
  status: string
  note?: string | null
  student: { id: number; name: string; reg_no: string }
  offer: {
    id: number
    source: string
    organisation_name: string
    role_title: string
    start_date: string | null
    end_date: string | null
    has_letter: boolean
  }
}

export function SupervisorPlacements() {
  const flash = useFlash()
  const [status, setStatus] = useState(() => initialParam<string>('status', 'offer_uploaded', ['offer_uploaded', 'verified', 'officially_approved', 'cancelled', '']))
  const [verifyId, setVerifyId] = useState<number | null>(null)
  const [cancelId, setCancelId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const { data, error, loading, reload } = useApi<{ items: Placement[] }>(
    `/api/supervisor/placements${status ? `?status=${status}` : ''}`
  )

  async function runAction(id: number, action: 'verify' | 'cancel', note: string | null) {
    setBusy(true)
    try {
      await api(`/api/supervisor/placements/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      })
      flash.ok(
        action === 'verify'
          ? 'Placement verified. Weekly logs are now open for the student.'
          : 'Placement rejected and cancelled.'
      )
      setVerifyId(null)
      setCancelId(null)
      reload()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        icon={<FileCheck2 className="text-primary dark:text-blue-400" size={24} />}
        title="Placement Verification"
        hint="Review and verify accepted internship offers for your assigned students."
      />
      <Flash flash={flash} />

      <PlacementChanges onChanged={reload} />

      <div className="flex flex-wrap items-center gap-3">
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
      </div>

      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!loading && data?.items.length === 0 && (
        <EmptyState
          title="No placements found"
          hint="Placements for your assigned students appear here once they accept an internship offer."
        />
      )}

      <div className="space-y-3">
        {data?.items.map((p) => (
          <Card key={p.id} className="space-y-2 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">
                  {p.student.name}{' '}
                  <span className="font-normal text-slate-500">({p.student.reg_no})</span>
                </p>
                <p>
                  {p.offer.role_title} at {p.offer.organisation_name}
                </p>
                <p className="text-xs text-slate-500">
                  {p.offer.source === 'self_found' ? 'Self-found' : 'Via application'} ·{' '}
                  {fmtDate(p.offer.start_date)} to {fmtDate(p.offer.end_date)}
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
                  onClick={() =>
                    downloadFile(
                      `/api/offers/${p.offer.id}/letter`,
                      `offer-letter-${p.offer.id}`
                    ).catch(flash.fail)
                  }
                >
                  View letter
                </Button>
              )}
              {p.status === 'offer_uploaded' && (
                <>
                  <Button size="sm" onClick={() => setVerifyId(p.id)}>
                    Verify Placement
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => setCancelId(p.id)}>
                    Reject / Cancel
                  </Button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={verifyId !== null}
        title="Verify Placement"
        message="Verify this placement for your assigned student? They will be marked as placed and standard weekly logs will open."
        confirmLabel="Verify Placement"
        busy={busy}
        onConfirm={() => verifyId !== null && void runAction(verifyId, 'verify', null)}
        onCancel={() => setVerifyId(null)}
      />

      <PromptDialog
        open={cancelId !== null}
        title="Reject / Cancel Placement"
        message="Provide the reason for rejecting this placement (required):"
        placeholder="Reason for rejection"
        required
        confirmLabel="Reject Placement"
        busy={busy}
        onConfirm={(note) => cancelId !== null && void runAction(cancelId, 'cancel', note)}
        onCancel={() => setCancelId(null)}
      />
    </div>
  )
}

interface ChangeItem {
  offer: Placement['offer']
  student: Placement['student']
  current: { placement_id: number; status: string; offer: Placement['offer'] } | null
}

/** Accepted offers that will replace a student's current placement once the supervisor verifies them. */
function PlacementChanges({ onChanged }: { onChanged: () => void }) {
  const flash = useFlash()
  const { data, reload } = useApi<{ items: ChangeItem[] }>('/api/supervisor/placement-changes')
  const [verifyItem, setVerifyItem] = useState<ChangeItem | null>(null)
  const [rejectId, setRejectId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(offerId: number, action: 'verify' | 'reject', note: string | null) {
    setBusy(true)
    try {
      await api(`/api/supervisor/placement-changes/${offerId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      })
      flash.ok(
        action === 'verify'
          ? 'New placement verified. The previous placement has been replaced.'
          : 'Placement change rejected. The current placement is unchanged.'
      )
      setVerifyItem(null)
      setRejectId(null)
      reload()
      onChanged()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  if (!data || data.items.length === 0) return <Flash flash={flash} />

  return (
    <Card className="space-y-3 border-amber-200 p-4 dark:border-amber-900/50">
      <div>
        <h2 className="font-semibold">Placement Change Requests ({data.items.length})</h2>
        <p className="text-xs text-slate-500">
          These students accepted a new offer while already placed. Verifying replaces their current placement.
        </p>
      </div>
      <Flash flash={flash} />
      {data.items.map((c) => (
        <div key={c.offer.id} className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
          <p className="font-semibold">
            {c.student.name} <span className="font-normal text-slate-500">({c.student.reg_no})</span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-md bg-slate-50 p-2 dark:bg-slate-800/50">
              <p className="text-xs text-slate-500">Current placement (will be removed)</p>
              {c.current ? (
                <p className="line-through decoration-rose-400">
                  {c.current.offer.role_title} at {c.current.offer.organisation_name}
                </p>
              ) : (
                <p className="text-slate-500">None</p>
              )}
            </div>
            <div className="rounded-md bg-emerald-50 p-2 dark:bg-emerald-950/30">
              <p className="text-xs text-slate-500">New placement</p>
              <p>
                {c.offer.role_title} at {c.offer.organisation_name}
              </p>
              <p className="text-xs text-slate-500">
                {c.offer.source === 'self_found' ? 'Self-found' : 'Via application'} · {fmtDate(c.offer.start_date)} to{' '}
                {fmtDate(c.offer.end_date)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.offer.has_letter && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => downloadFile(`/api/offers/${c.offer.id}/letter`, `offer-letter-${c.offer.id}`).catch(flash.fail)}
              >
                View letter
              </Button>
            )}
            <Button size="sm" onClick={() => setVerifyItem(c)}>
              Verify &amp; Replace
            </Button>
            <Button size="sm" variant="danger" onClick={() => setRejectId(c.offer.id)}>
              Reject
            </Button>
          </div>
        </div>
      ))}

      <ConfirmDialog
        open={verifyItem !== null}
        title="Verify Placement Change"
        message={
          verifyItem
            ? `Verify "${verifyItem.offer.role_title}" at ${verifyItem.offer.organisation_name} for ${verifyItem.student.name}?` +
              (verifyItem.current
                ? ` The current placement at ${verifyItem.current.offer.organisation_name} will be removed and replaced.`
                : '')
            : ''
        }
        confirmLabel="Verify & Replace"
        busy={busy}
        onConfirm={() => verifyItem && void run(verifyItem.offer.id, 'verify', null)}
        onCancel={() => setVerifyItem(null)}
      />
      <PromptDialog
        open={rejectId !== null}
        title="Reject Placement Change"
        message="Provide the reason for rejecting this change (required). The current placement stays unchanged."
        placeholder="Reason for rejection"
        required
        confirmLabel="Reject Change"
        busy={busy}
        onConfirm={(note) => rejectId !== null && void run(rejectId, 'reject', note)}
        onCancel={() => setRejectId(null)}
      />
    </Card>
  )
}
