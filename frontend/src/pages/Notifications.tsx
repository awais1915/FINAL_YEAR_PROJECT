import { useState } from 'react'
import { Bell, CheckCheck, CheckCircle2, Trash2 } from 'lucide-react'
import { NOTIFICATIONS_CHANGED_EVENT } from '@/components/AppLayout'
import { ConfirmDialog } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Badge, Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface NotificationItem {
  id: number
  kind: string
  title: string
  body: string | null
  read: boolean
  created_at: string
}

type FilterTab = 'all' | 'unread' | 'academic' | 'placement'

const ACADEMIC_KINDS = new Set(['academic', 'submission', 'review', 'meeting', 'announcement', 'assignment'])

export function Notifications() {
  const { data, error, loading, reload } = useApi<{ unread: number; items: NotificationItem[] }>('/api/notifications')
  const [filter, setFilter] = useState<FilterTab>('all')
  const [confirmClearAll, setConfirmClearAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const flash = useFlash()

  const notifyHeader = () => {
    reload()
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
  }

  async function markOneRead(id: number) {
    try {
      await api(`/api/notifications/${id}/read`, { method: 'POST' })
      notifyHeader()
    } catch (e) {
      flash.fail(e)
    }
  }

  async function markAllRead() {
    try {
      await api('/api/notifications/read-all', { method: 'POST' })
      flash.ok('All notifications marked as read.')
      notifyHeader()
    } catch (e) {
      flash.fail(e)
    }
  }

  async function clearOne(id: number) {
    try {
      await api(`/api/notifications/${id}`, { method: 'DELETE' })
      notifyHeader()
    } catch (e) {
      flash.fail(e)
    }
  }

  async function clearAll() {
    setBusy(true)
    try {
      await api('/api/notifications', { method: 'DELETE' })
      flash.ok('All notifications cleared.')
      setConfirmClearAll(false)
      notifyHeader()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  const allItems = data?.items ?? []
  const items = allItems.filter((n) => {
    if (filter === 'unread') return !n.read
    if (filter === 'academic') return ACADEMIC_KINDS.has(n.kind)
    if (filter === 'placement') return !ACADEMIC_KINDS.has(n.kind)
    return true
  })

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Bell className="text-primary dark:text-blue-400" size={22} />}
        title="Notifications"
        hint="In-app alerts for academic updates, submission tasks, supervisor feedback, meetings, and applications."
        action={
          <div className="flex flex-wrap gap-2">
            {data && data.unread > 0 && (
              <Button variant="outline" size="sm" onClick={() => void markAllRead()} className="gap-1.5 text-xs">
                <CheckCheck size={14} /> Mark All Read ({data.unread})
              </Button>
            )}
            {allItems.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirmClearAll(true)}
                className="gap-1.5 text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400"
              >
                <Trash2 size={14} /> Clear All
              </Button>
            )}
          </div>
        }
      />

      <Flash flash={flash} />

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {(
          [
            ['all', `All (${allItems.length})`],
            ['unread', `Unread (${data?.unread ?? 0})`],
            ['academic', 'Academic Updates'],
            ['placement', 'Applications & Placement'],
          ] as const
        ).map(([k, lbl]) => (
          <Button
            key={k}
            size="sm"
            variant={filter === k ? 'default' : 'outline'}
            onClick={() => setFilter(k)}
            className="text-xs"
          >
            {lbl}
          </Button>
        ))}
      </div>

      {loading && <LoadingRows rows={3} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!loading && !error && items.length === 0 && (
        <EmptyState
          title="No notifications in this view"
          hint="Alerts for new assignments, weekly submission tasks, supervisor feedback, and placement updates appear here."
        />
      )}

      <div className="space-y-2.5">
        {items.map((n) => {
          const isAcademic = ACADEMIC_KINDS.has(n.kind)
          return (
            <Card
              key={n.id}
              className={`p-4 text-sm transition ${
                n.read
                  ? 'opacity-90'
                  : 'border-primary/40 bg-blue-50/20 dark:border-blue-500/40 dark:bg-blue-950/15'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.read && (
                      <span
                        aria-label="Unread"
                        className="inline-block h-2 w-2 rounded-full bg-primary dark:bg-blue-400"
                      />
                    )}
                    <p className={`text-slate-900 dark:text-slate-100 ${n.read ? 'font-medium' : 'font-semibold'}`}>
                      {n.title}
                    </p>
                    <Badge
                      className={`capitalize ${
                        isAcademic
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {isAcademic ? `Academic · ${label(n.kind)}` : label(n.kind)}
                    </Badge>
                  </div>
                  {n.body && <p className="text-xs text-slate-600 dark:text-slate-300">{n.body}</p>}
                  <p className="text-xs text-slate-400">{fmtDateTime(n.created_at)}</p>
                </div>

                <div className="flex items-center gap-1.5">
                  {!n.read && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void markOneRead(n.id)}
                      className="h-8 gap-1 px-2.5 text-xs"
                    >
                      <CheckCircle2 size={13} /> Mark Read
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void clearOne(n.id)}
                    aria-label="Clear notification"
                    className="h-8 gap-1 px-2.5 text-xs text-slate-500 hover:text-rose-600"
                  >
                    <Trash2 size={13} /> Clear
                  </Button>
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      <ConfirmDialog
        open={confirmClearAll}
        title="Clear All Notifications"
        message="Are you sure you want to clear all notifications from your inbox? This only clears your notification list and will not delete any announcements, submissions, meetings, or applications."
        confirmLabel="Clear All Notifications"
        destructive
        busy={busy}
        onConfirm={clearAll}
        onCancel={() => setConfirmClearAll(false)}
      />
    </div>
  )
}
