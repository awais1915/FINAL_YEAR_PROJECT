import { useRef, useState, type FormEvent } from 'react'
import { GraduationCap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, selectCls } from '@/components/common'
import { api, downloadFile } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import type { StudentRow } from '@/lib/useStudents'

interface Overview {
  unassigned: { registration_id: number; student_id: number; name: string; reg_no: string }[]
  assigned: { student_id: number; name: string; reg_no: string; supervisor_id: number }[]
  supervisors: { id: number; name: string; students: number }[]
}

export function CoordinatorStudents() {
  const [q, setQ] = useState('')
  const [offset, setOffset] = useState(0)
  const list = useApi<{ total: number; students: StudentRow[] }>(`/api/coordinator/students?limit=20&offset=${offset}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`)
  const ov = useApi<Overview>('/api/coordinator/assignments')
  const flash = useFlash()
  const refresh = () => { list.reload(); ov.reload() }

  async function assign(student_id: number, supervisor_id: number) {
    try { await api('/api/coordinator/assignments', { method: 'POST', body: JSON.stringify({ student_id, supervisor_id }) }); flash.ok('Supervisor assigned. Both have been notified.'); refresh() } catch (e) { flash.fail(e) }
  }
  async function auto() {
    if (!window.confirm('Assign every unassigned student to the least-loaded supervisor?')) return
    try { const r = await api<{ assigned: number }>('/api/coordinator/assignments/auto', { method: 'POST' }); flash.ok(`${r.assigned} students assigned.`); refresh() } catch (e) { flash.fail(e) }
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={<GraduationCap className="text-primary dark:text-blue-400" size={24} />} title="Students & Supervisors" hint="Import students, assign faculty supervisors and balance workloads."
        action={<Button variant="outline" size="sm" onClick={() => downloadFile('/api/coordinator/export/students', 'students.csv').catch(flash.fail)}>Export CSV</Button>} />
      <Flash flash={flash} />
      <ImportStudents flash={flash} onDone={refresh} />
      <AddSupervisor flash={flash} onDone={refresh} />

      <Card className="space-y-3 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Supervisor workload</h2><Button size="sm" onClick={auto} disabled={!ov.data || ov.data.unassigned.length === 0}>Auto-assign unassigned</Button></div>
        {ov.loading && <LoadingRows rows={1} />}
        {ov.error && <ErrorBox message={ov.error} onRetry={ov.reload} />}
        <ul className="flex flex-wrap gap-2">{ov.data?.supervisors.map((s) => <li key={s.id} className="rounded-full bg-slate-100 px-3 py-1 dark:bg-slate-800">{s.name}: {s.students}</li>)}</ul>
        {ov.data && ov.data.unassigned.length > 0 && <>
          <h3 className="pt-2 font-medium">Unassigned students ({ov.data.unassigned.length})</h3>
          <ul className="space-y-2">{ov.data.unassigned.map((u) => <li key={u.student_id} className="flex flex-wrap items-center justify-between gap-2"><span>{u.name} ({u.reg_no})</span>
            <select aria-label={`Assign supervisor for ${u.name}`} className={selectCls} defaultValue="" onChange={(e) => e.target.value && assign(u.student_id, Number(e.target.value))}><option value="">Assign supervisor…</option>{ov.data!.supervisors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></li>)}</ul></>}
      </Card>

      <section className="space-y-3">
        <div className="flex gap-2"><Input aria-label="Search students" placeholder="Search by name or registration number" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0) }} /></div>
        {list.loading && <LoadingRows />}
        {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
        {list.data?.students.length === 0 && <EmptyState title="No students found" hint="Import a student list to get started." />}
        <div className="space-y-2">{list.data?.students.map((s) => (
          <Card key={s.student_id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <div><p className="font-semibold">{s.name}</p><p className="text-xs text-slate-500">{s.reg_no} · semester {s.semester ?? '—'} · CGPA {s.cgpa ?? '—'} · supervisor: {s.supervisor ?? 'not assigned'}</p></div>
            <div className="flex items-center gap-2"><Pill value={s.stage} />
              {ov.data && ov.data.supervisors.length > 0 && <select aria-label={`Reassign ${s.name}`} className={selectCls} defaultValue="" onChange={(e) => e.target.value && assign(s.student_id, Number(e.target.value))}><option value="">{s.supervisor ? 'Reassign…' : 'Assign…'}</option>{ov.data.supervisors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div>
          </Card>))}</div>
        {list.data && <div className="flex items-center justify-between text-sm"><span>{list.data.total} students</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>Previous</Button><Button size="sm" variant="outline" disabled={offset + 20 >= list.data.total} onClick={() => setOffset(offset + 20)}>Next</Button></div></div>}
      </section>
    </div>
  )
}

function AddSupervisor({ flash, onDone }: { flash: FlashState; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try { await api('/api/coordinator/supervisors', { method: 'POST', body: JSON.stringify({ full_name: String(f.get('full_name')), email: String(f.get('email')), designation: String(f.get('designation') ?? '') || null }) }); flash.ok('Supervisor account created. They sign in with their university Microsoft account.'); setOpen(false); onDone() } catch (er) { flash.fail(er) }
  }
  if (!open) return <div><Button variant="outline" size="sm" onClick={() => setOpen(true)}>Add faculty supervisor</Button></div>
  return <Card className="p-4"><form onSubmit={submit} className="grid gap-2 text-sm sm:grid-cols-3"><Input name="full_name" required minLength={3} placeholder="Full name" aria-label="Full name" /><Input name="email" type="email" required placeholder="University email" aria-label="Email" /><Input name="designation" placeholder="Designation (optional)" aria-label="Designation" /><div className="flex gap-2 sm:col-span-3"><Button type="submit">Create</Button><Button type="button" variant="outline" onClick={() => setOpen(false)}>Close</Button></div></form></Card>
}

interface Preview { total: number; valid: number; rows: { row: number; errors: string[]; warnings: string[]; name: string | null }[] }

function ImportStudents({ flash, onDone }: { flash: FlashState; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [pv, setPv] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const send = (path: string) => { const fd = new FormData(); fd.append('file', file as File); return api<Preview & { created?: number }>(path, { method: 'POST', body: fd }) }

  async function template() {
    const t = await api<{ filename: string; csv: string }>('/api/coordinator/import/students/template')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t.csv], { type: 'text/csv' })); a.download = t.filename; a.click(); URL.revokeObjectURL(a.href)
  }
  async function check() { setBusy(true); try { setPv(await send('/api/coordinator/import/students/preview')) } catch (e) { setPv(null); flash.fail(e) } finally { setBusy(false) } }
  async function commit() {
    setBusy(true)
    try { const r = await send('/api/coordinator/import/students/commit'); flash.ok(`${r.created} students imported.`); setFile(null); setPv(null); if (ref.current) ref.current.value = ''; onDone() } catch (e) { flash.fail(e) } finally { setBusy(false) }
  }
  return (
    <Card className="space-y-3 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Import student list (CSV / Excel)</h2><Button size="sm" variant="outline" onClick={template}>Template</Button></div>
      <input ref={ref} type="file" accept=".csv,.xlsx" aria-label="Student list file" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPv(null) }} />
      {file && <div><Button size="sm" onClick={check} disabled={busy}>Check file</Button></div>}
      {pv && <div className="space-y-2"><p>{pv.valid} of {pv.total} rows are valid.</p>
        <div className="max-h-48 overflow-auto rounded-md border border-slate-200 dark:border-slate-800"><table className="w-full text-left text-xs"><tbody>{pv.rows.map((r) => <tr key={r.row} className="border-t border-slate-200 dark:border-slate-800"><td className="p-2">{r.row}</td><td className="p-2">{r.name ?? '—'}</td><td className="p-2">{r.errors.length ? <span className="text-rose-700 dark:text-rose-300">{r.errors.join('; ')}</span> : 'OK'}{r.warnings.length > 0 && <span className="block text-amber-700 dark:text-amber-300">{r.warnings.join('; ')}</span>}</td></tr>)}</tbody></table></div>
        {pv.valid === pv.total && pv.total > 0 ? <Button size="sm" onClick={commit} disabled={busy}>Import {pv.total} students</Button> : <p className="text-xs text-slate-500">Nothing is imported unless every row is valid.</p>}</div>}
    </Card>
  )
}
