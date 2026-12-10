import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  CalendarRange,
  Check,
  Copy,
  Eye,
  EyeOff,
  GraduationCap,
  History,
  KeyRound,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  UserPlus,
  Users as UsersIcon,
} from 'lucide-react'
import { ConfirmDialog, Modal } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pager, areaCls, selectCls } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDateTime, label } from '@/lib/format'
import { initialParam } from '@/lib/query'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import { cn } from '@/lib/utils'

type Cat = 'grading' | 'policy' | 'access' | 'coordinators' | 'users' | 'sessions' | 'audit'
interface ConfigItem { key: string; value: unknown; source: string; editable: boolean }

const CATS: { key: Cat; title: string; desc: string; icon: ReactNode; keywords: string }[] = [
  { key: 'grading', title: 'Evaluation & Grading', desc: 'Component weights and the pass mark used to compute final results.', icon: <Scale size={18} />, keywords: 'weights pass mark marks result evaluation viva report onsite faculty activity log' },
  { key: 'policy', title: 'Internship Policy', desc: 'Meeting frequency, progress-report weeks and eligibility thresholds.', icon: <GraduationCap size={18} />, keywords: 'meetings interval days reports fortnightly weeks eligibility cgpa credit hours' },
  { key: 'access', title: 'Sign-in & Access', desc: 'Which e-mail domains may be used for new accounts.', icon: <ShieldCheck size={18} />, keywords: 'email domain sign in login access allowed' },
  { key: 'coordinators', title: 'Coordinator Management', desc: 'Add another Coordinator account and see existing Coordinators.', icon: <UserPlus size={18} />, keywords: 'coordinator add create account admin password' },
  { key: 'users', title: 'User Accounts', desc: 'Activate or deactivate student, supervisor and coordinator accounts.', icon: <UsersIcon size={18} />, keywords: 'users accounts activate deactivate students supervisors' },
  { key: 'sessions', title: 'Academic Sessions', desc: 'Internship cycles and which one is active.', icon: <CalendarRange size={18} />, keywords: 'session semester academic calendar activate' },
  { key: 'audit', title: 'Audit Log', desc: 'Who changed what, and when.', icon: <History size={18} />, keywords: 'audit log history changes actions' },
]

export function CoordinatorSettings() {
  const flash = useFlash()
  const [cat, setCat] = useState<Cat>(() => initialParam('section', 'grading', CATS.map((c) => c.key)))
  const [q, setQ] = useState('')
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? CATS.filter((c) => `${c.title} ${c.desc} ${c.keywords}`.toLowerCase().includes(t)) : CATS
  }, [q])
  const current = CATS.find((c) => c.key === cat)!

  return (
    <div className="space-y-6">
      <PageHeader icon={<Settings className="text-primary dark:text-blue-400" size={24} />} title="System Settings" hint="Administrative controls. Every change is validated by the server and written to the audit log." />
      <Flash flash={flash} />
      <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
        <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
          <label className="relative block">
            <span className="sr-only">Search settings</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings…" className="pl-9" />
          </label>
          <nav aria-label="Settings categories" className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            {shown.length === 0 && <p className="px-2 text-sm text-slate-500">No setting matches “{q}”.</p>}
            {shown.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setCat(c.key)}
                aria-current={cat === c.key ? 'page' : undefined}
                className={cn(
                  'flex shrink-0 items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition lg:w-full',
                  cat === c.key ? 'border-blue-200 bg-blue-50 text-primary dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300' : 'border-transparent hover:bg-white dark:hover:bg-slate-900',
                )}
              >
                <span className="mt-0.5 shrink-0">{c.icon}</span>
                <span>
                  <span className="block whitespace-nowrap text-sm font-medium lg:whitespace-normal">{c.title}</span>
                  <span className="hidden text-xs text-slate-500 lg:block">{c.desc}</span>
                </span>
              </button>
            ))}
          </nav>
        </aside>
        <section className="min-w-0 space-y-4" aria-labelledby="settings-title">
          <div>
            <h2 id="settings-title" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-slate-100">{current.icon}{current.title}</h2>
            <p className="text-sm text-slate-500">{current.desc}</p>
          </div>
          {(cat === 'grading' || cat === 'policy' || cat === 'access') && <ConfigSection cat={cat} flash={flash} />}
          {cat === 'coordinators' && <Coordinators flash={flash} />}
          {cat === 'users' && <Users flash={flash} />}
          {cat === 'sessions' && <Sessions flash={flash} />}
          {cat === 'audit' && <Audit />}
        </section>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------- configuration values
function useConfig() {
  return useApi<{ items: ConfigItem[] }>('/api/coordinator/config')
}

function SettingCard({ title, desc, source, children }: { title: string; desc: string; source?: string; children: ReactNode }) {
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <p className="text-sm text-slate-500">{desc}</p>
        </div>
        {source && <Badge className="text-[11px]">{source}</Badge>}
      </div>
      {children}
    </Card>
  )
}

function useSave(flash: FlashState, reload: () => void) {
  const [busy, setBusy] = useState<string | null>(null)
  async function save(key: string, value: unknown, okText: string) {
    setBusy(key)
    try {
      await api(`/api/coordinator/config/${key}`, { method: 'PUT', body: JSON.stringify({ value }) })
      flash.ok(okText)
      reload()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(null)
    }
  }
  return { busy, save }
}

const WEIGHT_LABEL: Record<string, string> = {
  onsite_supervisor: 'On-site supervisor evaluation',
  report_viva: 'Final report & viva',
  faculty_evaluation: 'Faculty supervisor evaluation',
  activity_log: 'Weekly activity log',
}

function ConfigSection({ cat, flash }: { cat: 'grading' | 'policy' | 'access'; flash: FlashState }) {
  const { data, error, loading, reload } = useConfig()
  const { busy, save } = useSave(flash, reload)
  if (loading && !data) return <LoadingRows rows={2} />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />
  const get = (k: string) => data.items.find((i) => i.key === k)
  const k = (key: string) => `${key}-${JSON.stringify(get(key)?.value)}`   // remount the form after a save

  if (cat === 'grading') {
    const w = get('evaluation.weights')
    const p = get('evaluation.pass_mark_percent')
    return (
      <div className="space-y-4">
        {w && <WeightsForm key={k(w.key)} item={w} busy={busy === w.key} onSave={(v) => save(w.key, v, 'Evaluation weights saved.')} />}
        {p && (
          <NumberSetting key={k(p.key)} item={p} title="Pass mark" desc="Minimum weighted percentage needed to pass the internship." unit="%" min={0} max={100} step={0.5}
            busy={busy === p.key} onSave={(v) => save(p.key, v, 'Pass mark saved.')} required />
        )}
      </div>
    )
  }
  if (cat === 'policy') {
    const iv = get('meetings.min_interval_days')
    const wk = get('reports.fortnightly_weeks')
    const cg = get('eligibility.min_cgpa')
    const ch = get('eligibility.min_credit_hours')
    return (
      <div className="space-y-4">
        {iv && <NumberSetting key={k(iv.key)} item={iv} title="Supervisor meeting interval" desc="Maximum days between supervisor meetings before a student is flagged." unit="days" min={1} max={60} step={1} integer required busy={busy === iv.key} onSave={(v) => save(iv.key, v, 'Meeting interval saved.')} />}
        {wk && <WeeksSetting key={k(wk.key)} item={wk} busy={busy === wk.key} onSave={(v) => save(wk.key, v, 'Progress report weeks saved.')} />}
        {cg && <NumberSetting key={k(cg.key)} item={cg} title="Minimum CGPA" desc="Students below this CGPA are flagged at import. Leave empty to skip the check (until CUST confirms the value)." min={0} max={4} step={0.01} busy={busy === cg.key} onSave={(v) => save(cg.key, v, 'Minimum CGPA saved.')} />}
        {ch && <NumberSetting key={k(ch.key)} item={ch} title="Minimum credit hours" desc="Students below this are flagged at import. Leave empty to skip the check." min={0} max={200} step={1} integer busy={busy === ch.key} onSave={(v) => save(ch.key, v, 'Minimum credit hours saved.')} />}
      </div>
    )
  }
  const dm = get('auth.allowed_email_domains')
  return dm ? <DomainsSetting key={k(dm.key)} item={dm} busy={busy === dm.key} onSave={(v) => save(dm.key, v, 'Allowed e-mail domains saved.')} /> : <EmptyState title="No access settings available" />
}

function WeightsForm({ item, busy, onSave }: { item: ConfigItem; busy: boolean; onSave: (v: Record<string, number>) => void }) {
  const initial = (item.value && typeof item.value === 'object' ? item.value : {}) as Record<string, number>
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.keys(WEIGHT_LABEL).map((key) => [key, initial[key] !== undefined ? String(initial[key]) : ''])))
  const nums = Object.fromEntries(Object.entries(vals).map(([key, v]) => [key, Number(v)]))
  const filled = Object.values(vals).every((v) => v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0)
  const total = Object.values(nums).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0)
  const valid = filled && Math.abs(total - 100) < 1e-6
  return (
    <SettingCard title="Result component weights" desc="How much each component contributes to the final result. The four weights must add up to exactly 100." source={item.source}>
      <div className="grid gap-3 sm:grid-cols-2">
        {Object.entries(WEIGHT_LABEL).map(([key, text]) => (
          <label key={key} className="text-sm">
            <span className="mb-1 block text-slate-600 dark:text-slate-300">{text}</span>
            <div className="flex items-center gap-2">
              <Input type="number" min={0} max={100} step={0.5} value={vals[key]} onChange={(e) => setVals({ ...vals, [key]: e.target.value })} aria-label={`${text} weight`} />
              <span className="text-sm text-slate-500">%</span>
            </div>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn('text-sm font-medium', valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600')}>Total: {Number.isFinite(total) ? total : '—'}%{valid ? '' : ' (must be 100%)'}</p>
        <Button size="sm" disabled={!valid || busy} onClick={() => onSave(nums)}>{busy ? 'Saving…' : 'Save weights'}</Button>
      </div>
    </SettingCard>
  )
}

function NumberSetting({ item, title, desc, unit, min, max, step, integer, required, busy, onSave }: {
  item: ConfigItem; title: string; desc: string; unit?: string; min: number; max: number; step: number; integer?: boolean; required?: boolean
  busy: boolean; onSave: (v: number | null) => void
}) {
  const [text, setText] = useState(item.value === null || item.value === undefined ? '' : String(item.value))
  const empty = text.trim() === ''
  const n = Number(text)
  const error = empty ? (required ? 'A value is required.' : null)
    : !Number.isFinite(n) || n < min || n > max ? `Enter a number from ${min} to ${max}.`
    : integer && !Number.isInteger(n) ? 'Enter a whole number.' : null
  return (
    <SettingCard title={title} desc={desc} source={item.source}>
      <form className="flex flex-wrap items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (!error) onSave(empty ? null : n) }}>
        <div>
          <div className="flex items-center gap-2">
            <Input type="number" min={min} max={max} step={step} value={text} onChange={(e) => setText(e.target.value)} className="w-40" aria-label={title} aria-invalid={!!error} placeholder={required ? '' : 'Not checked'} />
            {unit && <span className="text-sm text-slate-500">{unit}</span>}
          </div>
          {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
        </div>
        <Button size="sm" type="submit" disabled={!!error || busy}>{busy ? 'Saving…' : 'Save'}</Button>
      </form>
    </SettingCard>
  )
}

function WeeksSetting({ item, busy, onSave }: { item: ConfigItem; busy: boolean; onSave: (v: number[]) => void }) {
  const [text, setText] = useState(Array.isArray(item.value) ? (item.value as number[]).join(', ') : '')
  const parts = text.split(',').map((s) => s.trim()).filter(Boolean)
  const nums = parts.map(Number)
  const ok = parts.length > 0 && nums.every((x) => Number.isInteger(x) && x >= 1 && x <= 12) && nums.every((x, i) => i === 0 || x > nums[i - 1])
  return (
    <SettingCard title="Progress report weeks" desc="Week numbers after which students submit a progress report (increasing, e.g. 2, 4, 6)." source={item.source}>
      <form className="flex flex-wrap items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(nums) }}>
        <div>
          <Input value={text} onChange={(e) => setText(e.target.value)} className="w-56" aria-label="Progress report weeks" placeholder="2, 4, 6" />
          {!ok && <p className="mt-1 text-xs text-rose-600">Enter increasing week numbers from 1 to 12, separated by commas.</p>}
        </div>
        <Button size="sm" type="submit" disabled={!ok || busy}>{busy ? 'Saving…' : 'Save'}</Button>
      </form>
    </SettingCard>
  )
}

function DomainsSetting({ item, busy, onSave }: { item: ConfigItem; busy: boolean; onSave: (v: string[]) => void }) {
  const [list, setList] = useState<string[]>(Array.isArray(item.value) ? (item.value as string[]) : [])
  const [draft, setDraft] = useState('')
  const d = draft.trim().toLowerCase().replace(/^@/, '')
  const draftOk = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && !list.includes(d)
  return (
    <SettingCard title="Allowed e-mail domains" desc="New accounts (including new Coordinators) must use one of these domains. Leave empty to allow any domain." source={item.source}>
      <div className="flex flex-wrap gap-2">
        {list.length === 0 && <span className="text-sm text-slate-500">Any domain is allowed.</span>}
        {list.map((x) => (
          <span key={x} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm dark:bg-slate-800">
            @{x}
            <button type="button" aria-label={`Remove ${x}`} className="ml-1 text-slate-400 hover:text-rose-600" onClick={() => setList(list.filter((y) => y !== x))}>×</button>
          </span>
        ))}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (draftOk) { setList([...list, d]); setDraft('') } }}>
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="cust.pk" className="w-56" aria-label="Domain to add" />
        <Button size="sm" variant="outline" type="submit" disabled={!draftOk}>Add domain</Button>
        <Button size="sm" type="button" disabled={busy} onClick={() => onSave(list)}>{busy ? 'Saving…' : 'Save domains'}</Button>
      </form>
    </SettingCard>
  )
}

// ---------------------------------------------------------------------------------------------- coordinator management
interface Coord { id: number; name: string; email: string; is_active: boolean; is_me: boolean; department: string | null; created_at: string }

function passwordProblems(pw: string, email: string, name: string): string[] {
  const out: string[] = []
  if (pw.length < 10) out.push('at least 10 characters')
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) out.push('upper- and lower-case letters')
  if (!/\d/.test(pw)) out.push('a digit')
  const low = pw.toLowerCase()
  const local = email.split('@')[0].toLowerCase()
  if ((local.length >= 4 && low.includes(local)) || name.split(/\s+/).some((w) => w.length >= 4 && low.includes(w.toLowerCase()))) out.push('no name or e-mail inside')
  return out
}

function Coordinators({ flash }: { flash: FlashState }) {
  const list = useApi<{ items: Coord[] }>('/api/coordinator/coordinators')
  const [adding, setAdding] = useState(false)
  const [created, setCreated] = useState<{ email: string; initial_password?: string } | null>(null)
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => setAdding(true)}><UserPlus size={16} /> Add Coordinator</Button></div>
      {list.loading && !list.data && <LoadingRows rows={2} />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {list.data && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60"><tr><th className="px-4 py-2.5 font-medium">Name</th><th className="px-4 py-2.5 font-medium">Department</th><th className="px-4 py-2.5 font-medium">Added</th><th className="px-4 py-2.5 font-medium">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {list.data.items.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5"><p className="font-medium text-slate-900 dark:text-slate-100">{c.name}{c.is_me && <span className="ml-2 text-xs text-slate-500">(you)</span>}</p><p className="text-xs text-slate-500">{c.email}</p></td>
                    <td className="px-4 py-2.5">{c.department ?? '—'}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{fmtDateTime(c.created_at)}</td>
                    <td className="px-4 py-2.5"><Badge className={c.is_active ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' : ''}>{c.is_active ? 'Active' : 'Inactive'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="text-xs text-slate-500">Coordinators use the same sign-in as everyone else. Passwords are stored only as bcrypt hashes; account creation is recorded in the audit log. Deactivate accounts from User Accounts.</p>
      {adding && (
        <AddCoordinatorModal
          flash={flash}
          onClose={() => setAdding(false)}
          onCreated={(r) => { setAdding(false); setCreated(r); list.reload() }}
        />
      )}
      {created && <CreatedModal r={created} onClose={() => setCreated(null)} />}
    </div>
  )
}

function AddCoordinatorModal({ flash, onClose, onCreated }: { flash: FlashState; onClose: () => void; onCreated: (r: { email: string; initial_password?: string }) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [dept, setDept] = useState('Software Engineering')
  const [mode, setMode] = useState<'set' | 'generate'>('generate')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const emailOk = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(email.trim())
  const nameOk = name.trim().length >= 3
  const problems = mode === 'set' ? passwordProblems(pw, email.trim(), name) : []
  const match = mode === 'generate' || pw === pw2
  const valid = nameOk && emailOk && dept.trim().length >= 2 && problems.length === 0 && match

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    setBusy(true); setServerError(null)
    try {
      const r = await api<{ email: string; initial_password?: string }>('/api/coordinator/coordinators', {
        method: 'POST',
        body: JSON.stringify({ full_name: name.trim(), email: email.trim(), department: dept.trim(), generate_password: mode === 'generate', ...(mode === 'set' ? { password: pw, confirm_password: pw2 } : {}) }),
      })
      flash.ok(`Coordinator account created for ${r.email}.`)
      onCreated(r)
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Could not create the account.')
    } finally {
      setBusy(false)
    }
  }
  const field = 'block text-sm'
  return (
    <Modal open title="Add Coordinator" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <label className={field}>Full name *
          <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1" autoComplete="off" aria-invalid={name !== '' && !nameOk} />
          {name !== '' && !nameOk && <span className="text-xs text-rose-600">At least 3 characters.</span>}
        </label>
        <label className={field}>E-mail address *
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1" autoComplete="off" aria-invalid={email !== '' && !emailOk} />
          {email !== '' && !emailOk && <span className="text-xs text-rose-600">Enter a valid e-mail address.</span>}
        </label>
        <label className={field}>Department *
          <Input value={dept} onChange={(e) => setDept(e.target.value)} className="mt-1" />
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm">Initial password</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'generate'} onChange={() => setMode('generate')} /> Generate a secure password</label>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'set'} onChange={() => setMode('set')} /> Set it myself</label>
          </div>
          {mode === 'set' && (
            <div className="space-y-2">
              <div className="relative">
                <Input type={show ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" autoComplete="new-password" className="pr-10" aria-label="Password" />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              </div>
              <Input type={show ? 'text' : 'password'} value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Confirm password" autoComplete="new-password" aria-label="Confirm password" />
              {pw !== '' && problems.length > 0 && <p className="text-xs text-rose-600">Needs: {problems.join(', ')}.</p>}
              {pw2 !== '' && !match && <p className="text-xs text-rose-600">The passwords do not match.</p>}
            </div>
          )}
          {mode === 'generate' && <p className="text-xs text-slate-500">A 14-character random password is generated and shown to you once. Hand it over privately; the new Coordinator can change it from the account menu.</p>}
        </fieldset>
        {serverError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{serverError}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!valid || busy}><KeyRound size={15} /> {busy ? 'Creating…' : 'Create account'}</Button>
        </div>
      </form>
    </Modal>
  )
}

function CreatedModal({ r, onClose }: { r: { email: string; initial_password?: string }; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <Modal open title="Coordinator account created" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p>The account <strong>{r.email}</strong> can sign in now.</p>
        {r.initial_password ? (
          <>
            <p className="text-slate-600 dark:text-slate-300">Initial password (shown only once — it is not stored in readable form):</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-lg bg-slate-100 px-3 py-2 font-mono text-base tracking-wide dark:bg-slate-800">{r.initial_password}</code>
              <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard?.writeText(r.initial_password ?? '').then(() => setCopied(true)) }}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </>
        ) : <p className="text-slate-600 dark:text-slate-300">They sign in with the password you set.</p>}
        <div className="flex justify-end"><Button onClick={onClose}>Done</Button></div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------------------------- users, sessions, audit
function Users({ flash }: { flash: FlashState }) {
  const [role, setRole] = useState('')
  const [q, setQ] = useState('')
  const [deactivate, setDeactivate] = useState<{ id: number; name: string } | null>(null)
  const { data, error, loading, reload } = useApi<{ items: { id: number; name: string; email: string; role: string; is_active: boolean }[] }>(`/api/coordinator/users${role ? `?role=${role}` : ''}`)
  async function setActive(id: number, active: boolean) {
    try { await api(`/api/coordinator/users/${id}/active?active=${active}`, { method: 'POST' }); flash.ok(active ? 'Account activated.' : 'Account deactivated.'); setDeactivate(null); reload() } catch (e) { flash.fail(e); setDeactivate(null) }
  }
  const t = q.trim().toLowerCase()
  const rows = (data?.items ?? []).filter((u) => !t || `${u.name} ${u.email}`.toLowerCase().includes(t))
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input placeholder="Search by name or e-mail" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        <select aria-label="Role" className={cn(selectCls, 'sm:w-48')} value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option><option value="student">Students</option><option value="supervisor">Supervisors</option><option value="coordinator">Coordinators</option>
        </select>
      </div>
      {loading && !data && <LoadingRows rows={2} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60"><tr><th className="px-4 py-2.5 font-medium">User</th><th className="px-4 py-2.5 font-medium">Role</th><th className="px-4 py-2.5 font-medium">Status</th><th className="px-4 py-2.5 font-medium"><span className="sr-only">Action</span></th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5"><p className="font-medium text-slate-900 dark:text-slate-100">{u.name}</p><p className="text-xs text-slate-500">{u.email}</p></td>
                    <td className="px-4 py-2.5 capitalize">{u.role}</td>
                    <td className="px-4 py-2.5"><Badge className={u.is_active ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' : ''}>{u.is_active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="px-4 py-2.5 text-right">
                      <Button size="sm" variant="outline" onClick={() => (u.is_active ? setDeactivate({ id: u.id, name: u.name }) : void setActive(u.id, true))}>{u.is_active ? 'Deactivate' : 'Activate'}</Button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No users match.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="text-xs text-slate-500">Roles cannot be changed or self-granted. Faculty accounts are added from the Supervisors page. You cannot deactivate yourself or the last active Coordinator.</p>
      <ConfirmDialog open={deactivate !== null} title="Deactivate account" message={`Deactivate ${deactivate?.name ?? 'this account'}? They will not be able to sign in until reactivated.`} confirmLabel="Deactivate" destructive
        onConfirm={() => deactivate && void setActive(deactivate.id, false)} onCancel={() => setDeactivate(null)} />
    </div>
  )
}

function Sessions({ flash }: { flash: FlashState }) {
  const { data, error, loading, reload } = useApi<{ items: { id: number; name: string; is_active: boolean; registrations: number; calendar: Record<string, unknown> }[] }>('/api/coordinator/sessions')
  const [name, setName] = useState('')
  const [cal, setCal] = useState('{}')
  const [activateId, setActivateId] = useState<number | null>(null)
  const calOk = (() => { try { const v = JSON.parse(cal); return v !== null && typeof v === 'object' && !Array.isArray(v) } catch { return false } })()
  async function create(e: FormEvent) {
    e.preventDefault()
    if (!calOk || name.trim().length < 3) return
    try { await api('/api/coordinator/sessions', { method: 'POST', body: JSON.stringify({ name: name.trim(), calendar: JSON.parse(cal) }) }); flash.ok('Session created.'); setName(''); setCal('{}'); reload() } catch (err) { flash.fail(err) }
  }
  async function confirmActivate() {
    if (activateId === null) return
    try { await api(`/api/coordinator/sessions/${activateId}/activate`, { method: 'POST' }); flash.ok('Session activated.'); setActivateId(null); reload() } catch (e) { flash.fail(e) }
  }
  return (
    <div className="space-y-3">
      {loading && !data && <LoadingRows rows={1} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      <div className="grid gap-3 md:grid-cols-2">
        {data?.items.map((s) => (
          <Card key={s.id} className="space-y-2 p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-slate-900 dark:text-slate-100">{s.name}</p>
              {s.is_active ? <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">Active</Badge> : <Button size="sm" variant="outline" onClick={() => setActivateId(s.id)}>Activate</Button>}
            </div>
            <p className="text-xs text-slate-500">{s.registrations} registrations</p>
            {Object.keys(s.calendar ?? {}).length > 0 && (
              <dl className="grid gap-1 text-xs">{Object.entries(s.calendar).map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-slate-500">{label(k)}</dt><dd className="text-right">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd></div>)}</dl>
            )}
          </Card>
        ))}
      </div>
      <Card className="p-5 text-sm">
        <form onSubmit={create} className="space-y-3">
          <h3 className="font-semibold">New academic session</h3>
          <label className="block">Name *<Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Summer 2027" className="mt-1" /></label>
          <label className="block">Calendar (optional, JSON object)
            <textarea className={areaCls} rows={3} value={cal} onChange={(e) => setCal(e.target.value)} aria-invalid={!calOk} />
            {!calOk && <span className="text-xs text-rose-600">Enter a JSON object, e.g. {'{"start": "2027-06-01"}'}</span>}
          </label>
          <Button size="sm" type="submit" disabled={name.trim().length < 3 || !calOk}>Create session</Button>
        </form>
      </Card>
      <ConfirmDialog open={activateId !== null} title="Activate academic session" message="Make this the active session? Only one academic session can be active at a time." confirmLabel="Activate session"
        onConfirm={confirmActivate} onCancel={() => setActivateId(null)} />
    </div>
  )
}

function Audit() {
  const [page, setPage] = useState(1)
  const [action, setAction] = useState('')
  const { data, error, loading, reload } = useApi<{ total: number; size: number; items: { id: number; at: string; actor_id: number | null; actor_role: string | null; action: string; entity: string; entity_id: string | null }[] }>(`/api/coordinator/audit?page=${page}${action ? `&action=${encodeURIComponent(action)}` : ''}`)
  return (
    <div className="space-y-3">
      <Input aria-label="Filter by action prefix" placeholder="Filter by action, e.g. user.create" value={action} onChange={(e) => { setAction(e.target.value); setPage(1) }} className="max-w-xs" />
      {loading && !data && <LoadingRows rows={2} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/60"><tr><th className="px-3 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Actor</th><th className="px-3 py-2 font-medium">Action</th><th className="px-3 py-2 font-medium">Record</th></tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">{data.items.map((a) => <tr key={a.id}><td className="px-3 py-2">{fmtDateTime(a.at)}</td><td className="px-3 py-2">{a.actor_role ?? '—'} #{a.actor_id ?? '—'}</td><td className="px-3 py-2 font-mono">{a.action}</td><td className="px-3 py-2">{a.entity} {a.entity_id}</td></tr>)}</tbody>
              </table>
            </div>
          </Card>
          <Pager page={page} total={data.total} size={data.size} onPage={setPage} />
        </>
      )}
    </div>
  )
}
