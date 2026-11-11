import { useState, type FormEvent } from 'react'
import { BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, selectCls } from '@/components/common'
import { api, downloadFile } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fmtDate } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface Res { id: number; title: string; description: string | null; category: string; audience: string; file_kind: string; created_at: string }

export function Resources() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<{ items: Res[] }>('/api/resources')
  const flash = useFlash()
  const [busy, setBusy] = useState(false)
  const isCoord = user?.role === 'coordinator'

  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    setBusy(true)
    try { await api('/api/coordinator/resources', { method: 'POST', body: new FormData(form) }); flash.ok('Resource uploaded.'); form.reset(); reload() } catch (er) { flash.fail(er) } finally { setBusy(false) }
  }
  async function remove(id: number) {
    if (!window.confirm('Delete this resource?')) return
    try { await api(`/api/coordinator/resources/${id}`, { method: 'DELETE' }); reload() } catch (er) { flash.fail(er) }
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={<BookOpen className="text-primary dark:text-blue-400" size={24} />} title={isCoord ? 'Documents & Resources' : 'Learning Resources'} hint="Templates, policies and guides shared by the Internship Coordinator." />
      <Flash flash={flash} />
      {isCoord && (
        <Card className="p-5">
          <form onSubmit={upload} className="grid gap-3 text-sm sm:grid-cols-2">
            <label>Title *<Input name="title" required minLength={3} className="mt-1" /></label>
            <label>Category<select name="category" className={`${selectCls} mt-1 w-full`}><option value="template">Template</option><option value="policy">Policy</option><option value="guide">Guide</option><option value="general">General</option></select></label>
            <label>Audience<select name="audience" className={`${selectCls} mt-1 w-full`}><option value="all">Everyone</option><option value="students">Students</option><option value="supervisors">Supervisors</option></select></label>
            <label>Description<Input name="description" maxLength={500} className="mt-1" /></label>
            <label className="sm:col-span-2">File (PDF, DOCX, XLSX, PPTX, PNG, JPG, up to 10 MB) *<input name="file" type="file" required accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg" className="mt-1 block" /></label>
            <div className="sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</Button></div>
          </form>
        </Card>
      )}
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && <EmptyState title="No resources yet" />}
      <div className="grid gap-3 md:grid-cols-2">
        {data?.items.map((r) => (
          <Card key={r.id} className="space-y-1 p-4 text-sm">
            <p className="font-semibold">{r.title}</p>
            <p className="text-xs text-slate-500">{r.category} · {r.file_kind.toUpperCase()} · {fmtDate(r.created_at)}{isCoord ? ` · for ${r.audience}` : ''}</p>
            {r.description && <p className="text-slate-600 dark:text-slate-400">{r.description}</p>}
            <div className="flex gap-2 pt-1"><Button size="sm" variant="outline" onClick={() => downloadFile(`/api/resources/${r.id}/download`, `${r.title}.${r.file_kind}`).catch(flash.fail)}>Download</Button>
              {isCoord && <Button size="sm" variant="outline" onClick={() => remove(r.id)}>Delete</Button>}</div>
          </Card>
        ))}
      </div>
    </div>
  )
}
