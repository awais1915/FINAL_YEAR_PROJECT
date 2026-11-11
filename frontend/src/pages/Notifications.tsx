import { Bell } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { PageHeader } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'

interface N { id: number; kind: string; title: string; body: string | null; read: boolean; created_at: string }

export function Notifications() {
  const { data, error, loading, reload } = useApi<{ unread: number; items: N[] }>('/api/notifications')
  const mark = async (path: string) => { await api(path, { method: 'POST' }); reload() }
  return (
    <div className="space-y-6">
      <PageHeader icon={<Bell className="text-primary dark:text-blue-400" size={24} />} title="Notifications" hint="In-app notifications. Email delivery is not configured in this release."
        action={data && data.unread > 0 ? <Button variant="outline" size="sm" onClick={() => mark('/api/notifications/read-all')}>Mark all read ({data.unread})</Button> : undefined} />
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && <EmptyState title="No notifications" />}
      <div className="space-y-2">{data?.items.map((n) => (
        <Card key={n.id} className={`p-3 text-sm ${n.read ? '' : 'border-primary/40'}`}>
          <div className="flex items-start justify-between gap-2"><div><p className={n.read ? '' : 'font-semibold'}>{n.title}</p>{n.body && <p className="text-xs text-slate-600 dark:text-slate-400">{n.body}</p>}<p className="text-xs text-slate-500">{fmtDateTime(n.created_at)}</p></div>
            {!n.read && <Button size="sm" variant="outline" onClick={() => mark(`/api/notifications/${n.id}/read`)}>Mark read</Button>}</div>
        </Card>))}</div>
    </div>
  )
}
