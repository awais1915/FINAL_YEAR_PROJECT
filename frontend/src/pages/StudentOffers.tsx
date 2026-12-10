import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Download, Eye, FileCheck2, Upload, X } from 'lucide-react'
import { ConfirmDialog, Modal } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill } from '@/components/common'
import { api, downloadFile } from '@/lib/api'
import { fmtDate, fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface OfferItem {
  id: number
  source: string
  organisation_name: string
  role_title: string
  work_mode?: string
  start_date: string | null
  end_date: string | null
  decision_deadline?: string | null
  has_letter: boolean
  student_decision: string
  review_status: string
  review_note: string | null
  placement_status: string | null
  replacement_pending?: boolean
  created_at?: string
}

export function StudentOffers() {
  const offers = useApi<{ items: OfferItem[] }>('/api/student/offers')
  const placement = useApi<{ state: string }>('/api/student/placement')
  const flash = useFlash()

  const [detailOffer, setDetailOffer] = useState<OfferItem | null>(null)
  const [pendingDecision, setPendingDecision] = useState<{
    offer: OfferItem
    decision: 'accept' | 'decline'
  } | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = () => {
    offers.reload()
    placement.reload()
  }

  async function confirmDecision() {
    if (!pendingDecision) return
    setBusy(true)
    try {
      const { offer, decision } = pendingDecision
      const res = await api<{ message?: string }>(`/api/student/offers/${offer.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      })
      flash.ok(
        decision === 'accept'
          ? res?.message ?? 'Offer accepted. Waiting for your assigned supervisor to verify it.'
          : 'Offer declined.'
      )
      setPendingDecision(null)
      refresh()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<FileCheck2 className="text-primary dark:text-blue-400" size={22} />}
        title="Internship Offers"
        hint="Review received internship offers, download offer letters, and accept or decline offers."
        action={
          <Link to="../self-found">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Upload size={14} /> Submit Self-Found Offer
            </Button>
          </Link>
        }
      />

      <Flash flash={flash} />

      {placement.data && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <div className="flex items-center gap-2.5">
            <span className="font-medium text-slate-700 dark:text-slate-300">Current Placement Status:</span>
            <Pill value={placement.data.state} />
          </div>
          <span className="text-xs text-slate-500">
            An offer becomes a confirmed placement only after you accept it and your assigned supervisor verifies it.
          </span>
        </Card>
      )}

      {offers.loading && <LoadingRows rows={2} />}
      {offers.error && <ErrorBox message={offers.error} onRetry={offers.reload} />}
      {!offers.loading && !offers.error && offers.data?.items.length === 0 && (
        <EmptyState
          title="No offers received yet"
          hint="Offers recorded by the Coordinator or submitted via Self-Found Internship appear here."
        />
      )}

      {offers.data && offers.data.items.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Position</th>
                  <th className="px-4 py-3">Organisation</th>
                  <th className="px-4 py-3">Offer Date</th>
                  <th className="px-4 py-3">Deadline</th>
                  <th className="px-4 py-3">Your Decision</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {offers.data.items.map((o) => {
                  const decisionStatus =
                    o.student_decision === 'pending'
                      ? 'pending'
                      : o.student_decision === 'accepted'
                        ? 'offer_accepted'
                        : 'offer_declined'
                  const reviewBadge =
                    o.review_status === 'pending' ? 'pending_verification' : o.review_status

                  return (
                    <tr key={o.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                        {o.role_title}
                        <p className="text-xs font-normal text-slate-500">
                          {o.source === 'self_found' ? 'Self-found offer' : 'Portal application'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{o.organisation_name}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{fmtDate(o.created_at)}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {o.decision_deadline ? fmtDate(o.decision_deadline) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Pill value={decisionStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <Pill value={reviewBadge} />
                        {o.replacement_pending && (
                          <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                            Will replace your current placement once your supervisor verifies it
                          </p>
                        )}
                        {o.review_note && o.review_note.startsWith('Replaced by') && (
                          <p className="mt-1 text-xs text-slate-500">{o.review_note}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setDetailOffer(o)}
                            className="gap-1 text-xs"
                          >
                            <Eye size={13} /> Details
                          </Button>
                          {o.has_letter && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                downloadFile(`/api/offers/${o.id}/letter`, `offer-letter-${o.id}`).catch(flash.fail)
                              }
                              className="gap-1 text-xs"
                            >
                              <Download size={13} /> Letter
                            </Button>
                          )}
                          {o.student_decision === 'pending' && o.review_status !== 'rejected' && (
                            <>
                              <Button
                                size="sm"
                                onClick={() => setPendingDecision({ offer: o, decision: 'accept' })}
                                className="gap-1 text-xs"
                              >
                                <Check size={13} /> Accept
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setPendingDecision({ offer: o, decision: 'decline' })}
                                className="gap-1 text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400"
                              >
                                <X size={13} /> Reject
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Offer Details Modal */}
      <Modal
        open={detailOffer !== null}
        title={detailOffer ? detailOffer.role_title : 'Offer Details'}
        description={detailOffer ? detailOffer.organisation_name : undefined}
        onClose={() => setDetailOffer(null)}
      >
        {detailOffer && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/50">
              <div>
                <span className="text-slate-500">Source:</span>
                <p className="mt-0.5 font-medium capitalize">{label(detailOffer.source)}</p>
              </div>
              <div>
                <span className="text-slate-500">Work Mode:</span>
                <p className="mt-0.5 font-medium capitalize">{label(detailOffer.work_mode ?? 'unknown')}</p>
              </div>
              <div>
                <span className="text-slate-500">Internship Duration:</span>
                <p className="mt-0.5 font-medium">
                  {fmtDate(detailOffer.start_date)} to {fmtDate(detailOffer.end_date)}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Offer Received:</span>
                <p className="mt-0.5 font-medium">{fmtDateTime(detailOffer.created_at)}</p>
              </div>
              <div>
                <span className="text-slate-500">Student Decision:</span>
                <div className="mt-1">
                  <Pill
                    value={
                      detailOffer.student_decision === 'pending'
                        ? 'pending'
                        : detailOffer.student_decision === 'accepted'
                          ? 'offer_accepted'
                          : 'offer_declined'
                    }
                  />
                </div>
              </div>
              <div>
                <span className="text-slate-500">Supervisor Verification:</span>
                <div className="mt-1">
                  <Pill
                    value={
                      detailOffer.review_status === 'pending'
                        ? 'pending_verification'
                        : detailOffer.review_status
                    }
                  />
                </div>
              </div>
            </div>

            {detailOffer.review_note && (
              <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300">
                <strong>Review Note:</strong> {detailOffer.review_note}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              {detailOffer.has_letter && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadFile(`/api/offers/${detailOffer.id}/letter`, `offer-letter-${detailOffer.id}`).catch(
                      flash.fail
                    )
                  }
                >
                  Download Offer Letter
                </Button>
              )}
              {detailOffer.student_decision === 'pending' && detailOffer.review_status !== 'rejected' && (
                <>
                  <Button
                    size="sm"
                    onClick={() => {
                      const o = detailOffer
                      setDetailOffer(null)
                      setPendingDecision({ offer: o, decision: 'accept' })
                    }}
                  >
                    Accept Offer
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const o = detailOffer
                      setDetailOffer(null)
                      setPendingDecision({ offer: o, decision: 'decline' })
                    }}
                  >
                    Reject Offer
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Accept / Reject Confirmation Dialog */}
      <ConfirmDialog
        open={pendingDecision !== null}
        title={pendingDecision?.decision === 'accept' ? 'Accept Internship Offer' : 'Reject Internship Offer'}
        message={
          pendingDecision
            ? pendingDecision.decision === 'accept'
              ? `Accept the offer for "${pendingDecision.offer.role_title}" at ${pendingDecision.offer.organisation_name}? Once accepted, it will be sent to your assigned supervisor for placement verification.${placement.data && placement.data.state !== 'unplaced' ? ' After verification it will replace your current placement.' : ''}`
              : `Reject the offer for "${pendingDecision.offer.role_title}" at ${pendingDecision.offer.organisation_name}? This decision cannot be undone.`
            : ''
        }
        confirmLabel={pendingDecision?.decision === 'accept' ? 'Accept Offer' : 'Reject Offer'}
        destructive={pendingDecision?.decision === 'decline'}
        busy={busy}
        onConfirm={confirmDecision}
        onCancel={() => setPendingDecision(null)}
      />
    </div>
  )
}
