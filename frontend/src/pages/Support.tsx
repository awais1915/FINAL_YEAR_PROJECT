import { useState, type FormEvent } from 'react'
import { LifeBuoy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, areaCls } from '@/components/common'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface Issue { id: number; student: { id: number; name: string }; subject: string; details: string; status: string; response: string | null; created_at: string }

export function Support() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<{ items: Issue[] }>('/api/issues')
  const flash = useFlash()
  const [busy, setBusy] = useState(false)
  const student = user?.role === 'student'

  async function report(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    setBusy(true)
    try { await api('/api/student/issues', { method: 'POST', body: JSON.stringify({ subject: String(f.get('subject')), details: String(f.get('details')) }) }); flash.ok('Issue reported. Your supervisor and the Coordinator have been notified.'); form.reset(); reload() } catch (er) { flash.fail(er) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={<LifeBuoy className="text-primary dark:text-blue-400" size={24} />} title={student ? 'Report an Issue' : 'Student Issues'} hint={student ? 'Problems at your internship or with the system? Tell us here.' : user?.role === 'coordinator' ? 'Issues reported by students across all sections.' : 'Issues reported by students assigned to you.'} />
      <Flash flash={flash} />
      {student && (
        <Card className="p-5"><form onSubmit={report} className="space-y-2 text-sm">
          <Input name="subject" required minLength={3} maxLength={200} placeholder="Subject" aria-label="Subject" />
          <textarea name="details" required minLength={10} maxLength={4000} rows={4} className={areaCls} placeholder="Describe the issue (at least 10 characters)" aria-label="Details" />
          <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Report issue'}</Button></form></Card>
      )}
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && <EmptyState title="No issues" />}
      {data?.items.map((i) => <IssueCard key={i.id} i={i} staff={!student} flash={flash} onDone={reload} />)}
    </div>
  )
}

function IssueCard({ i, staff, flash, onDone }: { i: Issue; staff: boolean; flash: ReturnType<typeof useFlash>; onDone: () => void }) {
  const [text, setText] = useState('')
  async function respond(resolve: boolean) {
    try { await api(`/api/issues/${i.id}/respond`, { method: 'POST', body: JSON.stringify({ response: text, resolve }) }); flash.ok('Response sent.'); setText(''); onDone() } catch (e) { flash.fail(e) }
  }
  return (
    <Card className="space-y-2 p-4 text-sm">
      <div className="flex items-center justify-between"><p className="font-semibold">{i.subject}</p><Pill value={i.status} /></div>
      <p className="text-xs text-slate-500">{i.student.name} · {fmtDateTime(i.created_at)}</p>
      <p className="whitespace-pre-line">{i.details}</p>
      {i.response && <p className="rounded-md bg-slate-100 p-2 text-xs dark:bg-slate-800">Response: {i.response}</p>}
      {staff && i.status === 'open' && (
        <div className="space-y-2"><textarea aria-label="Response" className={areaCls} rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a response" />
          <div className="flex gap-2"><Button size="sm" disabled={text.trim().length < 2} onClick={() => respond(false)}>Reply</Button><Button size="sm" variant="outline" disabled={text.trim().length < 2} onClick={() => respond(true)}>Reply and resolve</Button></div></div>
      )}
    </Card>
  )
}
