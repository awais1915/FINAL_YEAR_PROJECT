import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, areaCls, selectCls } from '@/components/common'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fmtDate } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface Item { id: number; title: string; body: string; audience: string; created_at: string }

export function Announcements() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<{ items: Item[] }>('/api/announcements')
  const flash = useFlash()
  const [busy, setBusy] = useState(false)

  async function post(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    setBusy(true)
    try {
      await api('/api/coordinator/announcements', { method: 'POST', body: JSON.stringify({ title: String(f.get('title')), body: String(f.get('body')), audience: String(f.get('audience')) }) })
      flash.ok('Announcement published and notifications sent.')
      form.reset()
      reload()
    } catch (er) { flash.fail(er) } finally { setBusy(false) }
  }
  async function remove(id: number) {
    if (!window.confirm('Delete this announcement?')) return
    try { await api(`/api/coordinator/announcements/${id}`, { method: 'DELETE' }); reload() } catch (er) { flash.fail(er) }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Announcements</h2>
      <Flash flash={flash} />
      {user?.role === 'coordinator' && (
        <Card className="p-4">
          <form onSubmit={post} className="space-y-2 text-sm">
            <Input name="title" required minLength={3} placeholder="Title" aria-label="Announcement title" />
            <textarea name="body" required minLength={3} rows={3} maxLength={5000} className={areaCls} placeholder="Message" aria-label="Announcement message" />
            <div className="flex items-center gap-2"><select name="audience" className={selectCls} aria-label="Audience"><option value="all">Everyone</option><option value="students">Students</option><option value="supervisors">Supervisors</option></select>
              <Button type="submit" disabled={busy}>Publish</Button></div>
          </form>
        </Card>
      )}
      {loading && <LoadingRows rows={1} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && <EmptyState title="No announcements" />}
      {data?.items.map((a) => (
        <Card key={a.id} className="p-4 text-sm">
          <div className="flex items-start justify-between gap-2"><p className="font-semibold">{a.title}</p><span className="text-xs text-slate-500">{fmtDate(a.created_at)} · {a.audience}</span></div>
          <p className="mt-1 whitespace-pre-line text-slate-700 dark:text-slate-300">{a.body}</p>
          {user?.role === 'coordinator' && <Button size="sm" variant="outline" className="mt-2" onClick={() => remove(a.id)}>Delete</Button>}
        </Card>
      ))}
    </section>
  )
}
