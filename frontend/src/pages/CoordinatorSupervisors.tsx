import { useState, type FormEvent, type ReactNode } from 'react'
import { Edit2, Eye, Plus, Search, Trash2, UserCheck, Users } from 'lucide-react'
import { ConfirmDialog, Modal } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, selectCls } from '@/components/common'
import { api } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import { initialParam } from '@/lib/query'

function Label({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <label className={`mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300 ${className}`}>{children}</label>
}

export interface BatchItem {
  id: number
  name: string
  term: string | null
  year: number | null
  is_active: boolean
  students: number
  unsectioned: number
  unassigned: number
  sections: number
  cohorts?: Record<string, number>
}

export interface SectionItem {
  id: number
  name: string
  batch_id: number | null
  batch_name: string | null
  supervisor_id?: number | null
  supervisor_name?: string | null
  capacity: number | null
  size: number
  cohorts?: Record<string, number>
  supervisors: { id: number; name: string; students: number }[]
}

export interface SupervisorItem {
  id: number
  name: string
  email: string
  department?: string
  designation: string | null
  phone?: string | null
  max_students: number | null
  assigned: number
  remaining: number | null
  batches?: { id: number; name: string }[]
  sections: { section_id: number; name: string; batch_id?: number | null; batch_name?: string | null; students: number }[]
}

interface SupervisorDetail {
  id: number
  name: string
  email: string
  department: string
  designation: string | null
  phone: string | null
  max_students: number | null
  assigned: number
  batches: { id: number; name: string }[]
  sections: { section_id: number; name: string; batch_id: number | null; batch_name: string | null; students: number }[]
  students: {
    registration_id: number
    student_id: number
    reg_no: string
    name: string
    email: string
    academic_cohort: string | null
    semester: number | null
    cgpa: number | null
    section_id: number | null
    section: string | null
    batch_id: number | null
    batch: string | null
    placement_state: string
  }[]
}

type SupTab = 'directory' | 'allocation'

export function CoordinatorSupervisors() {
  const [tab, setTab] = useState<SupTab>(() => initialParam('tab', 'directory', ['directory', 'allocation'] as const))
  const [q, setQ] = useState('')
  const [batchId, setBatchId] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [editSup, setEditSup] = useState<SupervisorItem | null>(null)
  const [deleteSup, setDeleteSup] = useState<SupervisorItem | null>(null)
  const [reassignSupId, setReassignSupId] = useState('')
  const [busy, setBusy] = useState(false)

  const flash = useFlash()

  const params = new URLSearchParams()
  if (q.trim()) params.set('q', q.trim())
  if (batchId) params.set('batch_id', batchId)
  const supervisors = useApi<{ items: SupervisorItem[] }>(`/api/coordinator/supervisors?${params.toString()}`)
  const allSupervisors = useApi<{ items: SupervisorItem[] }>('/api/coordinator/supervisors')
  const batches = useApi<{ items: BatchItem[] }>('/api/coordinator/batches')
  const sections = useApi<{ items: SectionItem[] }>('/api/coordinator/sections')

  const refreshAll = () => {
    supervisors.reload()
    allSupervisors.reload()
    batches.reload()
    sections.reload()
  }

  async function handleDeleteSupervisor() {
    if (!deleteSup) return
    const hasDeps = deleteSup.assigned > 0 || deleteSup.sections.length > 0
    if (hasDeps && !reassignSupId) {
      flash.fail(new Error('Select a replacement supervisor to reassign active sections and students before deleting.'))
      return
    }
    setBusy(true)
    try {
      const qs = reassignSupId ? `?reassign_to_supervisor_id=${encodeURIComponent(reassignSupId)}` : ''
      const r = await api<{ reassigned_students: number; reassigned_sections: number }>(
        `/api/coordinator/supervisors/${deleteSup.id}${qs}`,
        { method: 'DELETE' }
      )
      flash.ok(
        `Supervisor "${deleteSup.name}" deleted${
          r.reassigned_students || r.reassigned_sections
            ? ` (${r.reassigned_sections} section(s) and ${r.reassigned_students} student(s) reassigned)`
            : ''
        }.`
      )
      setDeleteSup(null)
      setReassignSupId('')
      if (detailId === deleteSup.id) setDetailId(null)
      refreshAll()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<UserCheck className="text-primary dark:text-blue-400" size={24} />}
        title="Faculty Supervisors Management"
        hint="Search and filter supervisors by internship batch, inspect assigned sections and students, and manage supervisor assignments."
        action={
          <Button size="sm" onClick={() => setShowAdd(!showAdd)}>
            <Plus size={16} /> Add Faculty Supervisor
          </Button>
        }
      />

      <Flash flash={flash} />

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <Button size="sm" variant={tab === 'directory' ? 'default' : 'outline'} onClick={() => setTab('directory')}>
          <Users size={15} className="mr-1.5" /> Supervisor Directory &amp; Assigned Students
        </Button>
        <Button size="sm" variant={tab === 'allocation' ? 'default' : 'outline'} onClick={() => setTab('allocation')}>
          <UserCheck size={15} className="mr-1.5" /> Section &amp; Student Allocation Engine
        </Button>
      </div>

      {showAdd && (
        <AddSupervisorForm
          flash={flash}
          onDone={() => {
            setShowAdd(false)
            refreshAll()
          }}
          onCancel={() => setShowAdd(false)}
        />
      )}

      {tab === 'directory' && (
        <section className="space-y-4">
          <Card className="grid gap-3 p-4 sm:grid-cols-2">
            <div>
              <Label>Search Supervisor by Name or Email</Label>
              <div className="relative">
                <Search size={15} className="absolute left-3 top-3 text-slate-400" />
                <Input
                  aria-label="Search supervisors"
                  placeholder="Dr. Ahmed Raza or supervisor@internsync.demo"
                  className="pl-9"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>Filter by Internship Batch</Label>
              <select
                aria-label="Filter supervisors by internship batch"
                className={`${selectCls} w-full`}
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
              >
                <option value="">All internship batches</option>
                {(batches.data?.items ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </Card>

          {supervisors.loading && <LoadingRows />}
          {supervisors.error && <ErrorBox message={supervisors.error} onRetry={supervisors.reload} />}
          {!supervisors.loading && !supervisors.error && supervisors.data?.items.length === 0 && (
            <EmptyState title="No supervisors match your search" hint="Clear the search/batch filter or add a new faculty supervisor." />
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {supervisors.data?.items.map((s) => (
              <Card key={s.id} className="flex flex-col justify-between space-y-3 p-4 text-sm">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{s.name}</h2>
                      <p className="text-xs text-slate-500">
                        {s.designation ?? 'Faculty Supervisor'} · {s.department ?? 'Software Engineering'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {s.email} {s.phone ? `· ${s.phone}` : ''}
                      </p>
                    </div>
                    <Badge className="bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                      {s.assigned} / {s.max_students ?? '∞'} students
                    </Badge>
                  </div>

                  <div className="space-y-1 text-xs">
                    <div>
                      <span className="font-medium text-slate-600 dark:text-slate-300">Internship Batches: </span>
                      {s.batches && s.batches.length > 0 ? (
                        <span className="inline-flex flex-wrap gap-1">
                          {s.batches.map((b) => (
                            <Badge key={b.id} className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {b.name}
                            </Badge>
                          ))}
                        </span>
                      ) : (
                        <span className="text-slate-400">No active batch assignments</span>
                      )}
                    </div>
                    <div>
                      <span className="font-medium text-slate-600 dark:text-slate-300">Assigned Sections: </span>
                      {s.sections.length > 0 ? (
                        <span className="inline-flex flex-wrap gap-1">
                          {s.sections.map((sec) => (
                            <Badge key={sec.section_id} className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                              {sec.name} ({sec.students} students{sec.batch_name ? ` · ${sec.batch_name}` : ''})
                            </Badge>
                          ))}
                        </span>
                      ) : (
                        <span className="text-slate-400">None</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <Button size="sm" variant="outline" onClick={() => setDetailId(s.id)}>
                    <Eye size={14} /> View Details &amp; Students ({s.assigned})
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditSup(s)}>
                    <Edit2 size={14} /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-rose-300 bg-rose-600 text-white hover:bg-rose-700 dark:border-rose-800 dark:bg-rose-600"
                    onClick={() => {
                      setDeleteSup(s)
                      setReassignSupId('')
                    }}
                  >
                    <Trash2 size={14} /> Delete
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      {tab === 'allocation' && (
        <SupervisorAllocationSection
          flash={flash}
          sections={sections.data?.items ?? []}
          supervisors={allSupervisors.data?.items ?? []}
          onChanged={refreshAll}
        />
      )}

      {detailId !== null && (
        <SupervisorDetailModal
          supervisorId={detailId}
          onClose={() => setDetailId(null)}
        />
      )}

      {editSup !== null && (
        <EditSupervisorModal
          supervisor={editSup}
          flash={flash}
          onClose={() => setEditSup(null)}
          onSaved={() => {
            setEditSup(null)
            refreshAll()
          }}
        />
      )}

      {deleteSup !== null && (
        <Modal
          open
          title={`Delete Supervisor: ${deleteSup.name}`}
          onClose={() => setDeleteSup(null)}
          maxWidthClass="max-w-md"
        >
          <div className="space-y-4 text-sm">
            {deleteSup.assigned > 0 || deleteSup.sections.length > 0 ? (
              <>
                <p className="text-slate-600 dark:text-slate-300">
                  <strong>{deleteSup.name}</strong> currently supervises <strong>{deleteSup.sections.length} section(s)</strong> and{' '}
                  <strong>{deleteSup.assigned} student(s)</strong>. To prevent orphaned records, select another supervisor to reassign them to before deleting:
                </p>
                <div>
                  <Label>Reassign Sections &amp; Students To *</Label>
                  <select
                    aria-label="Replacement supervisor"
                    className={`${selectCls} w-full`}
                    value={reassignSupId}
                    onChange={(e) => setReassignSupId(e.target.value)}
                  >
                    <option value="">Select replacement supervisor…</option>
                    {(allSupervisors.data?.items ?? [])
                      .filter((x) => x.id !== deleteSup.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} ({x.assigned}/{x.max_students ?? '∞'})
                        </option>
                      ))}
                  </select>
                </div>
              </>
            ) : (
              <p className="text-slate-600 dark:text-slate-300">
                Are you sure you want to permanently delete <strong>{deleteSup.name}</strong>? This supervisor has no active section or student dependencies.
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Button variant="outline" size="sm" onClick={() => setDeleteSup(null)} disabled={busy}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={busy || ((deleteSup.assigned > 0 || deleteSup.sections.length > 0) && !reassignSupId)}
                className="bg-rose-600 text-white hover:bg-rose-700"
                onClick={() => void handleDeleteSupervisor()}
              >
                {busy ? 'Deleting…' : deleteSup.assigned > 0 || deleteSup.sections.length > 0 ? 'Reassign & Delete' : 'Delete Supervisor'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function AddSupervisorForm({
  flash,
  onDone,
  onCancel,
}: {
  flash: FlashState
  onDone: () => void
  onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const maxRaw = String(f.get('max_students') ?? '').trim()
    setBusy(true)
    try {
      await api('/api/coordinator/supervisors', {
        method: 'POST',
        body: JSON.stringify({
          full_name: String(f.get('full_name') ?? '').trim(),
          email: String(f.get('email') ?? '').trim(),
          department: String(f.get('department') ?? 'Software Engineering').trim() || 'Software Engineering',
          designation: String(f.get('designation') ?? '').trim() || null,
          phone: String(f.get('phone') ?? '').trim() || null,
          max_students: maxRaw ? Number(maxRaw) : null,
        }),
      })
      flash.ok('Faculty supervisor created.')
      onDone()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="p-4">
      <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <Label>Full Name *</Label>
          <Input name="full_name" required minLength={3} placeholder="Dr. Sara Khan" />
        </div>
        <div>
          <Label>University Email *</Label>
          <Input name="email" type="email" required placeholder="sara.khan@cust.edu.pk" />
        </div>
        <div>
          <Label>Designation</Label>
          <Input name="designation" placeholder="Assistant Professor / Lecturer" />
        </div>
        <div>
          <Label>Department</Label>
          <Input name="department" defaultValue="Software Engineering" />
        </div>
        <div>
          <Label>Phone</Label>
          <Input name="phone" pattern="[0-9+\-\s\(\)]*" maxLength={30} title="Use digits, spaces, +, - and brackets only." data-label="Phone number" placeholder="+92-51-111878787" />
        </div>
        <div>
          <Label>Max Student Capacity</Label>
          <Input name="max_students" type="number" min={1} max={500} placeholder="e.g. 35" />
        </div>
        <div className="flex gap-2 sm:col-span-3">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Creating…' : 'Create Supervisor'}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  )
}

function EditSupervisorModal({
  supervisor,
  flash,
  onClose,
  onSaved,
}: {
  supervisor: SupervisorItem
  flash: FlashState
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(supervisor.name)
  const [email, setEmail] = useState(supervisor.email)
  const [department, setDepartment] = useState(supervisor.department ?? 'Software Engineering')
  const [designation, setDesignation] = useState(supervisor.designation ?? '')
  const [phone, setPhone] = useState(supervisor.phone ?? '')
  const [maxStudents, setMaxStudents] = useState(supervisor.max_students !== null ? String(supervisor.max_students) : '')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/api/coordinator/supervisors/${supervisor.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: name.trim(),
          email: email.trim(),
          department: department.trim() || 'Software Engineering',
          designation: designation.trim() || null,
          phone: phone.trim() || null,
          max_students: maxStudents.trim() ? Number(maxStudents.trim()) : null,
        }),
      })
      flash.ok(`Updated supervisor "${name.trim()}".`)
      onSaved()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title={`Edit Supervisor: ${supervisor.name}`} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <Label>Full Name *</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} />
        </div>
        <div>
          <Label>Email *</Label>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <Label>Department</Label>
          <Input value={department} onChange={(e) => setDepartment(e.target.value)} required />
        </div>
        <div>
          <Label>Designation</Label>
          <Input value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Assistant Professor" />
        </div>
        <div>
          <Label>Phone</Label>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} pattern="[0-9+\-\s\(\)]*" maxLength={30} title="Use digits, spaces, +, - and brackets only." data-label="Phone number" placeholder="+92-51-..." />
        </div>
        <div>
          <Label>Max Students Capacity</Label>
          <Input type="number" min={1} max={500} value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="No limit" />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 sm:col-span-2 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Saving…' : 'Save Changes'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function SupervisorDetailModal({ supervisorId, onClose }: { supervisorId: number; onClose: () => void }) {
  const { data, loading, error, reload } = useApi<SupervisorDetail>(`/api/coordinator/supervisors/${supervisorId}`)

  return (
    <Modal open title={data ? `Supervisor Details — ${data.name}` : 'Supervisor Details'} onClose={onClose} maxWidthClass="max-w-3xl">
      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <div className="space-y-4 text-sm">
          <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900/50">
            <div>
              <p className="text-slate-500">Full Name &amp; Designation</p>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {data.name} ({data.designation ?? 'Faculty'})
              </p>
            </div>
            <div>
              <p className="text-slate-500">Contact Information</p>
              <p className="font-semibold text-slate-900 dark:text-slate-100">{data.email}</p>
              <p className="text-slate-500">{data.phone ?? 'No phone listed'}</p>
            </div>
            <div>
              <p className="text-slate-500">Department &amp; Load</p>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {data.department} · {data.assigned} / {data.max_students ?? '∞'} students
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <p className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">Internship Batches ({data.batches.length})</p>
              {data.batches.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {data.batches.map((b) => (
                    <Badge key={b.id} className="bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                      {b.name}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-slate-400">No batches assigned</p>
              )}
            </div>
            <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <p className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">Assigned Sections ({data.sections.length})</p>
              {data.sections.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {data.sections.map((s) => (
                    <Badge key={s.section_id} className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                      {s.name} ({s.students} students{s.batch_name ? ` · ${s.batch_name}` : ''})
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-slate-400">No sections assigned</p>
              )}
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Assigned Students ({data.students.length})
            </h3>
            {data.students.length === 0 ? (
              <p className="text-xs text-slate-500">No students currently assigned to this supervisor.</p>
            ) : (
              <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="p-2">Reg No</th>
                      <th className="p-2">Name</th>
                      <th className="p-2">Academic Cohort</th>
                      <th className="p-2">Internship Batch</th>
                      <th className="p-2">Section</th>
                      <th className="p-2">Sem / CGPA</th>
                      <th className="p-2">Placement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.students.map((st) => (
                      <tr key={st.student_id} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="p-2 font-mono">{st.reg_no}</td>
                        <td className="p-2 font-medium">
                          {st.name}
                          <span className="block text-[11px] font-normal text-slate-400">{st.email}</span>
                        </td>
                        <td className="p-2">{st.academic_cohort ?? '—'}</td>
                        <td className="p-2">{st.batch ?? '—'}</td>
                        <td className="p-2">{st.section ?? 'Unsectioned'}</td>
                        <td className="p-2">
                          Sem {st.semester ?? '—'} · {st.cgpa ?? '—'}
                        </td>
                        <td className="p-2">
                          <Pill value={st.placement_state} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}

interface AutoAllocationPreview {
  mode: string
  digest: string
  decisions: {
    unit: string
    label: string
    supervisor_id: number | null
    supervisor_name: string | null
    students: number
    reason: string
  }[]
  supervisors: {
    id: number
    name: string
    before: number
    after: number
    capacity: number | null
  }[]
}

function SupervisorAllocationSection({
  flash,
  sections,
  supervisors,
  onChanged,
}: {
  flash: FlashState
  sections: SectionItem[]
  supervisors: SupervisorItem[]
  onChanged: () => void
}) {
  const [allocMode, setAllocMode] = useState<'section' | 'student'>('section')
  const [splitOversized, setSplitOversized] = useState(true)
  const [allocPv, setAllocPv] = useState<AutoAllocationPreview | null>(null)

  const [manSupId, setManSupId] = useState('')
  const [manSecId, setManSecId] = useState('')
  const [pendingManualAssign, setPendingManualAssign] = useState<{
    supervisor_id: number
    section_id: number
    confirm_replace: boolean
    allow_over_capacity: boolean
    message: string
  } | null>(null)

  const history = useApi<{
    items: {
      id: number
      registration_id: number
      reg_no: string
      supervisor: string
      source: string
      reason: string | null
      started_at: string
      ended_at: string | null
    }[]
  }>('/api/coordinator/allocation/history')

  async function previewAutoAllocation() {
    try {
      const r = await api<AutoAllocationPreview>('/api/coordinator/allocation/auto/preview', {
        method: 'POST',
        body: JSON.stringify({ mode: allocMode, split: splitOversized }),
      })
      setAllocPv(r)
    } catch (er) {
      flash.fail(er)
    }
  }

  async function applyAutoAllocation() {
    if (!allocPv) return
    try {
      const r = await api<{ assigned: number; unassigned: number }>('/api/coordinator/allocation/auto/apply', {
        method: 'POST',
        body: JSON.stringify({
          mode: allocMode,
          split: splitOversized,
          plan_digest: allocPv.digest,
        }),
      })
      flash.ok(`Supervisor allocation applied: ${r.assigned} students assigned (${r.unassigned} unassigned).`)
      setAllocPv(null)
      onChanged()
      history.reload()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function commitManualSectionAssign(payload: {
    supervisor_id: number
    section_id: number
    confirm_replace: boolean
    allow_over_capacity: boolean
  }) {
    try {
      const res = await api<{ assigned: number }>('/api/coordinator/allocation/manual/apply', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      flash.ok(`Assigned section to supervisor (${res.assigned} students updated).`)
      setPendingManualAssign(null)
      onChanged()
      history.reload()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function applyManualSectionAssign(e: FormEvent) {
    e.preventDefault()
    if (!manSupId || !manSecId) return
    try {
      const pv = await api<{
        students_in_scope: number
        will_assign: number
        will_replace_existing: number
        load_before: number
        load_after: number
        capacity: number | null
        over_capacity: boolean
      }>('/api/coordinator/allocation/manual/preview', {
        method: 'POST',
        body: JSON.stringify({ supervisor_id: Number(manSupId), section_id: Number(manSecId) }),
      })

      const payload = {
        supervisor_id: Number(manSupId),
        section_id: Number(manSecId),
        confirm_replace: pv.will_replace_existing > 0,
        allow_over_capacity: pv.over_capacity,
      }

      if (pv.will_replace_existing > 0 || pv.over_capacity) {
        const parts: string[] = []
        if (pv.will_replace_existing > 0) {
          parts.push(`${pv.will_replace_existing} student(s) in this section already have a supervisor assigned.`)
        }
        if (pv.over_capacity) {
          parts.push(`This assignment brings the supervisor's load to ${pv.load_after} (capacity ${pv.capacity}).`)
        }
        parts.push('Proceed with this section assignment?')
        setPendingManualAssign({ ...payload, message: parts.join(' ') })
        return
      }

      await commitManualSectionAssign(payload)
    } catch (er) {
      flash.fail(er)
    }
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-3 p-4 text-sm">
        <h2 className="font-semibold">Automatic Supervisor Allocation Engine</h2>
        <p className="text-xs text-slate-500">
          Allocates unassigned students or sections fairly while respecting supervisor capacity and preserving existing manual assignments.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Allocation Mode</Label>
            <select
              aria-label="Allocation Mode"
              className={`${selectCls} w-full`}
              value={allocMode}
              onChange={(e) => {
                setAllocMode(e.target.value as 'section' | 'student')
                setAllocPv(null)
              }}
            >
              <option value="section">Mode B — Section-to-Supervisor (keep sections together)</option>
              <option value="student">Mode A — Student-to-Supervisor (individual balancing)</option>
            </select>
          </div>
          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={splitOversized}
                onChange={(e) => {
                  setSplitOversized(e.target.checked)
                  setAllocPv(null)
                }}
              />
              Allow splitting a section if no single supervisor has capacity for the whole section
            </label>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={previewAutoAllocation}>
            Preview Allocation Plan
          </Button>
          {allocPv && allocPv.decisions.some((d) => d.supervisor_id !== null) && (
            <Button size="sm" onClick={applyAutoAllocation}>
              Confirm &amp; Apply ({allocPv.decisions.filter((d) => d.supervisor_id !== null).length} decisions)
            </Button>
          )}
        </div>

        {allocPv && (
          <div className="space-y-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
            <div className="max-h-48 overflow-auto rounded-md border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-slate-900">
                  <tr>
                    <th className="p-2">Target</th>
                    <th className="p-2">Students</th>
                    <th className="p-2">Supervisor</th>
                    <th className="p-2">Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {allocPv.decisions.map((d, idx) => (
                    <tr key={`${d.unit}-${idx}`} className="border-t border-slate-200 dark:border-slate-800">
                      <td className="p-2 font-medium">{d.label}</td>
                      <td className="p-2">{d.students}</td>
                      <td className="p-2">{d.supervisor_name ?? 'Unassigned'}</td>
                      <td className="p-2 text-slate-500">{d.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      {sections.length > 0 && (
        <Card className="space-y-3 p-4 text-sm">
          <h2 className="font-semibold">Manual Section-to-Supervisor Assignment</h2>
          <p className="text-xs text-slate-500">
            Every section has one assigned supervisor. A supervisor cannot be assigned to multiple sections within the same internship batch, but can be reused across different batches.
          </p>
          <form onSubmit={applyManualSectionAssign} className="flex flex-wrap items-end gap-2">
            <div>
              <Label>Section</Label>
              <select
                aria-label="Select Section"
                className={selectCls}
                value={manSecId}
                onChange={(e) => setManSecId(e.target.value)}
                required
              >
                <option value="">Choose section…</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.batch_name ?? 'Mixed'} · {s.size} students)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Supervisor</Label>
              <select
                aria-label="Select Supervisor"
                className={selectCls}
                value={manSupId}
                onChange={(e) => setManSupId(e.target.value)}
                required
              >
                <option value="">Choose supervisor…</option>
                {supervisors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.assigned}/{s.max_students ?? '∞'})
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" size="sm">
              Assign Section to Supervisor
            </Button>
          </form>
        </Card>
      )}

      <Card className="space-y-2 p-4 text-sm">
        <h3 className="font-semibold">Supervisor Assignment History</h3>
        {history.data?.items.length === 0 && <p className="text-xs text-slate-500">No assignments yet.</p>}
        {history.data && history.data.items.length > 0 && (
          <div className="max-h-48 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  <th className="p-1.5">Reg No</th>
                  <th className="p-1.5">Supervisor</th>
                  <th className="p-1.5">Source</th>
                  <th className="p-1.5">Reason</th>
                  <th className="p-1.5">Started At</th>
                </tr>
              </thead>
              <tbody>
                {history.data.items.slice(0, 25).map((h) => (
                  <tr key={h.id} className="border-b border-slate-100 dark:border-slate-800/50">
                    <td className="p-1.5 font-mono">{h.reg_no}</td>
                    <td className="p-1.5 font-medium">{h.supervisor}</td>
                    <td className="p-1.5">
                      <Pill value={h.source === 'manual' ? 'reviewed' : 'completed'} />
                    </td>
                    <td className="p-1.5 text-slate-500">{h.reason}</td>
                    <td className="p-1.5 text-slate-500">{fmtDateTime(h.started_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ConfirmDialog
        open={pendingManualAssign !== null}
        title="Confirm Section Supervisor Assignment"
        message={pendingManualAssign?.message ?? ''}
        confirmLabel="Confirm Assignment"
        onConfirm={() => pendingManualAssign && void commitManualSectionAssign(pendingManualAssign)}
        onCancel={() => setPendingManualAssign(null)}
      />
    </div>
  )
}
