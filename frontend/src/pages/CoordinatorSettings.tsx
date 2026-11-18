import { useState } from 'react'
import { Settings } from 'lucide-react'
import { ConfirmDialog } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pager, Pill, areaCls } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'

type Tab = 'config' | 'sessions' | 'users' | 'audit'

export function CoordinatorSettings() {
  const [tab, setTab] = useState<Tab>('config')
  const flash = useFlash()
  return (
    <div className="space-y-6">
      <PageHeader icon={<Settings className="text-primary dark:text-blue-400" size={24} />} title="System Settings" hint="Policy values, academic sessions, user accounts and the audit trail." />
      <Flash flash={flash} />
      <div className="flex flex-wrap gap-2">{(['config', 'sessions', 'users', 'audit'] as Tab[]).map((t) => <Button key={t} size="sm" variant={tab === t ? 'default' : 'outline'} onClick={() => setTab(t)}>{t === 'config' ? 'Policy settings' : t === 'audit' ? 'Audit log' : t[0].toUpperCase() + t.slice(1)}</Button>)}</div>
      {tab === 'config' && <Config flash={flash} />}
      {tab === 'sessions' && <Sessions flash={flash} />}
      {tab === 'users' && <Users flash={flash} />}
      {tab === 'audit' && <Audit />}
    </div>
  )
}

function Config({ flash }: { flash: FlashState }) {
  const { data, error, loading, reload } = useApi<{ items: { key: string; value: unknown; source: string; editable: boolean }[] }>('/api/coordinator/config')
  if (loading) return <LoadingRows />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  return <div className="space-y-3">{data.items.map((c) => <ConfigRow key={`${c.key}-${JSON.stringify(c.value)}`} c={c} flash={flash} onSaved={reload} />)}
    <p className="text-xs text-slate-500">Values marked &ldquo;needs confirmation&rdquo; come from unresolved SRS items. Nothing is assumed: an unset threshold means that check is skipped.</p></div>
}

function ConfigRow({ c, flash, onSaved }: { c: { key: string; value: unknown; source: string; editable: boolean }; flash: FlashState; onSaved: () => void }) {
  const [text, setText] = useState(JSON.stringify(c.value))
  async function save() {
    let value: unknown
    try { value = JSON.parse(text) } catch { flash.fail(new Error('Invalid JSON')); return }
    try { await api(`/api/coordinator/config/${c.key}`, { method: 'PUT', body: JSON.stringify({ value }) }); flash.ok(`${c.key} saved.`); onSaved() } catch (e) { flash.fail(e) }
  }
  return (
    <Card className="space-y-1 p-3 text-sm"><p className="font-mono text-xs font-semibold">{c.key}</p><p className="text-xs text-slate-500">source: {c.source}</p>
      <div className="flex flex-wrap gap-2"><Input aria-label={c.key} value={text} onChange={(e) => setText(e.target.value)} disabled={!c.editable} className="max-w-xl font-mono text-xs" />{c.editable && <Button size="sm" onClick={save}>Save</Button>}</div></Card>
  )
}

function Sessions({ flash }: { flash: FlashState }) {
  const { data, error, loading, reload } = useApi<{ items: { id: number; name: string; is_active: boolean; registrations: number; calendar: Record<string, unknown> }[] }>('/api/coordinator/sessions')
  const [name, setName] = useState('')
  const [cal, setCal] = useState('{}')
  const [activateId, setActivateId] = useState<number | null>(null)
  async function create() {
    let calendar: unknown
    try { calendar = JSON.parse(cal) } catch { flash.fail(new Error('Calendar must be valid JSON')); return }
    try { await api('/api/coordinator/sessions', { method: 'POST', body: JSON.stringify({ name, calendar }) }); flash.ok('Session created.'); setName(''); reload() } catch (e) { flash.fail(e) }
  }
  async function confirmActivate() {
    if (activateId === null) return
    try { await api(`/api/coordinator/sessions/${activateId}/activate`, { method: 'POST' }); flash.ok('Session activated.'); setActivateId(null); reload() } catch (e) { flash.fail(e) }
  }
  return (
    <div className="space-y-3">
      {loading && <LoadingRows rows={1} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.map((s) => <Card key={s.id} className="space-y-1 p-3 text-sm"><div className="flex items-center justify-between"><p className="font-semibold">{s.name}</p><div className="flex items-center gap-2">{s.is_active ? <Pill value="completed" /> : <Button size="sm" variant="outline" onClick={() => setActivateId(s.id)}>Activate</Button>}</div></div><p className="text-xs text-slate-500">{s.registrations} registrations</p><pre className="overflow-x-auto rounded bg-slate-100 p-2 text-xs dark:bg-slate-800">{JSON.stringify(s.calendar, null, 2)}</pre></Card>)}
      <Card className="space-y-2 p-4 text-sm"><h3 className="font-semibold">New session</h3><Input aria-label="Session name" placeholder="e.g. Summer 2027" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="block">Calendar (JSON, optional)<textarea className={areaCls} rows={3} value={cal} onChange={(e) => setCal(e.target.value)} /></label><Button size="sm" disabled={name.trim().length < 3} onClick={create}>Create</Button></Card>
      <ConfirmDialog
        open={activateId !== null}
        title="Activate Academic Session"
        message="Make this the active session? Only one academic session can be active at a time."
        confirmLabel="Activate Session"
        onConfirm={confirmActivate}
        onCancel={() => setActivateId(null)}
      />
    </div>
  )
}

function Users({ flash }: { flash: FlashState }) {
  const [role, setRole] = useState('')
  const [deactivateId, setDeactivateId] = useState<number | null>(null)
  const { data, error, loading, reload } = useApi<{ items: { id: number; name: string; email: string; role: string; is_active: boolean }[] }>(`/api/coordinator/users${role ? `?role=${role}` : ''}`)
  async function setActive(id: number, active: boolean) {
    try { await api(`/api/coordinator/users/${id}/active?active=${active}`, { method: 'POST' }); setDeactivateId(null); reload() } catch (e) { flash.fail(e) }
  }
  return (
    <div className="space-y-3">
      <select aria-label="Role" className="h-10 rounded-md border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800" value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option><option value="student">Students</option><option value="supervisor">Supervisors</option><option value="coordinator">Coordinators</option></select>
      {loading && <LoadingRows rows={2} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.map((u) => <Card key={u.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><p className="font-semibold">{u.name}</p><p className="text-xs text-slate-500">{u.email} · {u.role}</p></div><Button size="sm" variant="outline" onClick={() => (u.is_active ? setDeactivateId(u.id) : void setActive(u.id, true))}>{u.is_active ? 'Deactivate' : 'Activate'}</Button></Card>)}
      <p className="text-xs text-slate-500">Roles cannot be changed or self-granted. Faculty accounts are added from the Students page; the first Coordinator is created by the system administrator.</p>
      <ConfirmDialog
        open={deactivateId !== null}
        title="Deactivate User Account"
        message="Deactivate this account? They will no longer be able to sign in until reactivated."
        confirmLabel="Deactivate Account"
        destructive
        onConfirm={() => deactivateId !== null && void setActive(deactivateId, false)}
        onCancel={() => setDeactivateId(null)}
      />
    </div>
  )
}

function Audit() {
  const [page, setPage] = useState(1)
  const [action, setAction] = useState('')
  const { data, error, loading, reload } = useApi<{ total: number; size: number; items: { id: number; at: string; actor_id: number | null; actor_role: string | null; action: string; entity: string; entity_id: string | null }[] }>(`/api/coordinator/audit?page=${page}${action ? `&action=${encodeURIComponent(action)}` : ''}`)
  return (
    <div className="space-y-3">
      <Input aria-label="Filter by action prefix" placeholder="Filter by action, e.g. placement" value={action} onChange={(e) => { setAction(e.target.value); setPage(1) }} className="max-w-xs" />
      {loading && <LoadingRows rows={2} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && <><div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800"><table className="w-full text-left text-xs"><thead className="bg-slate-50 dark:bg-slate-800"><tr><th className="p-2">When</th><th className="p-2">Actor</th><th className="p-2">Action</th><th className="p-2">Record</th></tr></thead>
        <tbody>{data.items.map((a) => <tr key={a.id} className="border-t border-slate-200 dark:border-slate-800"><td className="p-2">{fmtDateTime(a.at)}</td><td className="p-2">{a.actor_role ?? '—'} #{a.actor_id ?? '—'}</td><td className="p-2">{a.action}</td><td className="p-2">{a.entity} {a.entity_id}</td></tr>)}</tbody></table></div>
        <Pager page={page} total={data.total} size={data.size} onPage={setPage} /></>}
    </div>
  )
}
