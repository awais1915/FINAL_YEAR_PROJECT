import { useState } from 'react'
import { ClipboardList, Eye, Pencil, Search, XCircle } from 'lucide-react'
import { ConfirmDialog, Modal, PromptDialog } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, selectCls } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDate, fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'
import { initialParam } from '@/lib/query'

interface AppItem {
  id: number
  status: string
  created_at: string
  updated_at: string
  note: string | null
  opportunity: {
    id: number
    title: string
    organisation: string
    domain?: string | null
    work_mode?: string
    location?: string | null
    application_deadline?: string | null
  }
  next_actions: string[]
  history: { from: string | null; to: string; note: string | null; at: string }[]
}

export function StudentApplications() {
  const apps = useApi<{
    items: AppItem[]
    external_claims: { opportunity_id: number; title: string; label: string }[]
  }>('/api/student/applications')
  const flash = useFlash()

  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState(() => initialParam<string>('status', ''))
  const [detailApp, setDetailApp] = useState<AppItem | null>(null)
  const [editApp, setEditApp] = useState<AppItem | null>(null)
  const [withdrawApp, setWithdrawApp] = useState<AppItem | null>(null)
  const [busy, setBusy] = useState(false)

  const items = (apps.data?.items ?? []).filter((a) => {
    const matchesQ =
      !q.trim() ||
      a.opportunity.title.toLowerCase().includes(q.trim().toLowerCase()) ||
      a.opportunity.organisation.toLowerCase().includes(q.trim().toLowerCase())
    const matchesStatus = !statusFilter || a.status === statusFilter
    return matchesQ && matchesStatus
  })

  async function confirmWithdraw() {
    if (!withdrawApp) return
    setBusy(true)
    try {
      await api(`/api/student/applications/${withdrawApp.id}/withdraw`, { method: 'POST' })
      flash.ok('Application withdrawn.')
      setWithdrawApp(null)
      apps.reload()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  async function saveNote(newNote: string) {
    if (!editApp) return
    setBusy(true)
    try {
      await api(`/api/student/applications/${editApp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ note: newNote || null }),
      })
      flash.ok('Application note updated.')
      setEditApp(null)
      apps.reload()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<ClipboardList className="text-primary dark:text-blue-400" size={22} />}
        title="My Applications"
        hint="Track applications submitted through the portal, view status history, or update/withdraw active applications."
      />

      <Flash flash={flash} />

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-3 text-slate-400" size={16} aria-hidden />
          <Input
            aria-label="Search applications"
            placeholder="Search by position or organisation name"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by status"
          className={`${selectCls} min-w-48`}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="submitted">Submitted</option>
          <option value="under_review">Under review</option>
          <option value="forwarded">Forwarded</option>
          <option value="shortlisted">Shortlisted</option>
          <option value="interview_scheduled">Interview scheduled</option>
          <option value="offer_received">Offer received</option>
          <option value="offer_accepted">Offer accepted</option>
          <option value="offer_declined">Offer declined</option>
          <option value="rejected">Rejected</option>
          <option value="withdrawn">Withdrawn</option>
        </select>
      </div>

      {apps.loading && <LoadingRows rows={3} />}
      {apps.error && <ErrorBox message={apps.error} onRetry={apps.reload} />}
      {!apps.loading && !apps.error && items.length === 0 && (
        <EmptyState
          title="No applications found"
          hint="Apply to approved opportunities from Discover Internships."
        />
      )}

      {items.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Position</th>
                  <th className="px-4 py-3">Organisation</th>
                  <th className="px-4 py-3">Applied Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {a.opportunity.title}
                      {a.note && (
                        <p className="mt-0.5 line-clamp-1 text-xs font-normal text-slate-500">Note: {a.note}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{a.opportunity.organisation}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{fmtDate(a.created_at)}</td>
                    <td className="px-4 py-3">
                      <Pill value={a.status} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDetailApp(a)}
                          className="gap-1 text-xs"
                        >
                          <Eye size={13} /> View
                        </Button>
                        {a.status === 'submitted' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEditApp(a)}
                            className="gap-1 text-xs"
                          >
                            <Pencil size={13} /> Edit Note
                          </Button>
                        )}
                        {a.next_actions.includes('withdrawn') && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setWithdrawApp(a)}
                            className="gap-1 text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400"
                          >
                            <XCircle size={13} /> Withdraw
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {apps.data && apps.data.external_claims.length > 0 && (
        <Card className="p-4 text-sm">
          <h3 className="mb-2 font-semibold text-slate-900 dark:text-slate-100">
            External Applications You Reported
          </h3>
          <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {apps.data.external_claims.map((c) => (
              <li key={c.opportunity_id} className="flex items-center justify-between py-2">
                <span className="font-medium text-slate-800 dark:text-slate-200">{c.title}</span>
                <span className="text-slate-500">{c.label}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* View Application Details Modal */}
      <Modal
        open={detailApp !== null}
        title={detailApp ? detailApp.opportunity.title : 'Application Details'}
        description={detailApp ? detailApp.opportunity.organisation : undefined}
        onClose={() => setDetailApp(null)}
      >
        {detailApp && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
              <div>
                <span className="text-slate-500">Current Status:</span>
                <div className="mt-1">
                  <Pill value={detailApp.status} />
                </div>
              </div>
              <div>
                <span className="text-slate-500">Submitted On:</span>
                <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                  {fmtDateTime(detailApp.created_at)}
                </p>
              </div>
              {detailApp.opportunity.domain && (
                <div>
                  <span className="text-slate-500">Domain:</span>
                  <p className="mt-0.5 font-medium">{detailApp.opportunity.domain}</p>
                </div>
              )}
              {detailApp.opportunity.location && (
                <div>
                  <span className="text-slate-500">Location:</span>
                  <p className="mt-0.5 font-medium">{detailApp.opportunity.location}</p>
                </div>
              )}
            </div>

            {detailApp.note && (
              <div>
                <p className="text-xs font-semibold text-slate-500">Cover Note</p>
                <p className="mt-1 rounded-md border border-slate-200 p-2.5 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  {detailApp.note}
                </p>
              </div>
            )}

            <div>
              <p className="mb-2 text-xs font-semibold text-slate-500">Status History</p>
              <ol className="space-y-2 border-l-2 border-slate-200 pl-3 text-xs dark:border-slate-700">
                {detailApp.history.map((h, i) => (
                  <li key={i} className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold capitalize text-slate-800 dark:text-slate-200">
                        {label(h.to)}
                      </span>
                      <span className="text-slate-400">{fmtDateTime(h.at)}</span>
                    </div>
                    {h.note && <p className="text-slate-500">{h.note}</p>}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Note Dialog */}
      <PromptDialog
        open={editApp !== null}
        title="Update Application Cover Note"
        message="You can update your optional note while your application status is Submitted."
        initialValue={editApp?.note ?? ''}
        placeholder="Enter cover note (optional)"
        confirmLabel="Save Note"
        busy={busy}
        onConfirm={saveNote}
        onCancel={() => setEditApp(null)}
      />

      {/* Withdraw Confirmation Dialog */}
      <ConfirmDialog
        open={withdrawApp !== null}
        title="Withdraw Application"
        message={
          withdrawApp
            ? `Are you sure you want to withdraw your application for "${withdrawApp.opportunity.title}" at ${withdrawApp.opportunity.organisation}?`
            : ''
        }
        confirmLabel="Withdraw Application"
        destructive
        busy={busy}
        onConfirm={confirmWithdraw}
        onCancel={() => setWithdrawApp(null)}
      />
    </div>
  )
}
