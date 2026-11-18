import { useState, type FormEvent, type ReactNode } from 'react'
import { GraduationCap, Layers, UploadCloud, UserCheck, Users } from 'lucide-react'
import { ConfirmDialog } from '@/components/Dialog'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, selectCls } from '@/components/common'
import { api, ApiError, downloadFile, uploadWithProgress } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import type { StudentRow } from '@/lib/useStudents'

function Label({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <label className={`mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300 ${className}`}>{children}</label>
}

type TabKey = 'directory' | 'import' | 'sections' | 'allocation'

interface BatchItem {
  id: number
  name: string
  term: string | null
  year: number | null
  is_active: boolean
  students: number
  unsectioned: number
  unassigned: number
  sections: number
}

interface SectionItem {
  id: number
  name: string
  batch_id: number | null
  batch_name: string | null
  capacity: number | null
  size: number
  supervisors: { id: number; name: string; students: number }[]
}

interface SupervisorItem {
  id: number
  name: string
  email: string
  designation: string | null
  max_students: number | null
  assigned: number
  remaining: number | null
  sections: { section_id: number; name: string; students: number }[]
}

export function CoordinatorStudents() {
  const [tab, setTab] = useState<TabKey>('directory')
  const flash = useFlash()

  const batches = useApi<{ session: string | null; items: BatchItem[] }>('/api/coordinator/batches')
  const sections = useApi<{ session: string; unsectioned: number; items: SectionItem[] }>('/api/coordinator/sections')
  const supervisors = useApi<{ items: SupervisorItem[] }>('/api/coordinator/supervisors')

  const refreshAll = () => {
    batches.reload()
    sections.reload()
    supervisors.reload()
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<GraduationCap className="text-primary dark:text-blue-400" size={24} />}
        title="Students, Batches, Sections & Supervisors"
        hint="Bulk student registration, automatic/manual batch & section management, and capacity-aware supervisor allocation."
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadFile('/api/coordinator/export/students', 'students.csv').catch(flash.fail)}
          >
            Export Students CSV
          </Button>
        }
      />

      <Flash flash={flash} />

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <Button size="sm" variant={tab === 'directory' ? 'default' : 'outline'} onClick={() => setTab('directory')}>
          <Users size={15} className="mr-1.5" /> Student Directory
        </Button>
        <Button size="sm" variant={tab === 'import' ? 'default' : 'outline'} onClick={() => setTab('import')}>
          <UploadCloud size={15} className="mr-1.5" /> Bulk Registration (CSV / Excel)
        </Button>
        <Button size="sm" variant={tab === 'sections' ? 'default' : 'outline'} onClick={() => setTab('sections')}>
          <Layers size={15} className="mr-1.5" /> Batches &amp; Sections
        </Button>
        <Button size="sm" variant={tab === 'allocation' ? 'default' : 'outline'} onClick={() => setTab('allocation')}>
          <UserCheck size={15} className="mr-1.5" /> Supervisor Allocation
        </Button>
      </div>

      {tab === 'directory' && (
        <StudentDirectoryTab
          flash={flash}
          batches={batches.data?.items ?? []}
          sections={sections.data?.items ?? []}
          supervisors={supervisors.data?.items ?? []}
          onChanged={refreshAll}
        />
      )}

      {tab === 'import' && <BulkImportTab flash={flash} onDone={refreshAll} />}

      {tab === 'sections' && (
        <BatchesAndSectionsTab
          flash={flash}
          batches={batches.data?.items ?? []}
          sections={sections.data?.items ?? []}
          unsectioned={sections.data?.unsectioned ?? 0}
          onChanged={refreshAll}
        />
      )}

      {tab === 'allocation' && (
        <SupervisorAllocationTab
          flash={flash}
          sections={sections.data?.items ?? []}
          supervisors={supervisors.data?.items ?? []}
          onChanged={refreshAll}
        />
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* TAB 1: STUDENT DIRECTORY                                                   */
/* -------------------------------------------------------------------------- */

function StudentDirectoryTab({
  flash,
  batches,
  sections,
  supervisors,
  onChanged,
}: {
  flash: FlashState
  batches: BatchItem[]
  sections: SectionItem[]
  supervisors: SupervisorItem[]
  onChanged: () => void
}) {
  const [q, setQ] = useState('')
  const [batchId, setBatchId] = useState('')
  const [sectionFilter, setSectionFilter] = useState('')
  const [offset, setOffset] = useState(0)

  const queryParams = new URLSearchParams({ limit: '20', offset: String(offset) })
  if (q.trim()) queryParams.set('q', q.trim())
  if (batchId) queryParams.set('batch_id', batchId)
  if (sectionFilter === 'unsectioned') queryParams.set('unsectioned', 'true')
  else if (sectionFilter) queryParams.set('section_id', sectionFilter)

  const list = useApi<{ total: number; students: StudentRow[] }>(`/api/coordinator/students?${queryParams.toString()}`)

  const batchMap = new Map(batches.map((b) => [b.id, b.name]))
  const sectionMap = new Map(sections.map((s) => [s.id, s.name]))

  async function assignSupervisor(student_id: number, supervisor_id: number) {
    try {
      await api('/api/coordinator/assignments', {
        method: 'POST',
        body: JSON.stringify({ student_id, supervisor_id }),
      })
      flash.ok('Supervisor assigned.')
      list.reload()
      onChanged()
    } catch (e) {
      flash.fail(e)
    }
  }

  async function moveSection(registration_id: number, to_section_id: string) {
    try {
      await api('/api/coordinator/sections/move', {
        method: 'POST',
        body: JSON.stringify({
          registration_ids: [registration_id],
          to_section_id: to_section_id === 'none' ? null : Number(to_section_id),
          reason: 'Manual Coordinator directory update',
          allow_batch_mismatch: true,
        }),
      })
      flash.ok('Student section updated.')
      list.reload()
      onChanged()
    } catch (e) {
      flash.fail(e)
    }
  }

  return (
    <section className="space-y-4">
      <Card className="grid gap-3 p-4 sm:grid-cols-3">
        <div>
          <Label>Search student</Label>
          <Input
            aria-label="Search students"
            placeholder="Name or Registration No"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setOffset(0)
            }}
          />
        </div>
        <div>
          <Label>Filter by Batch</Label>
          <select
            aria-label="Filter by Batch"
            className={`${selectCls} w-full`}
            value={batchId}
            onChange={(e) => {
              setBatchId(e.target.value)
              setOffset(0)
            }}
          >
            <option value="">All batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.students})
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Filter by Section</Label>
          <select
            aria-label="Filter by Section"
            className={`${selectCls} w-full`}
            value={sectionFilter}
            onChange={(e) => {
              setSectionFilter(e.target.value)
              setOffset(0)
            }}
          >
            <option value="">All sections</option>
            <option value="unsectioned">Unsectioned students only</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.size}/{s.capacity ?? '∞'})
              </option>
            ))}
          </select>
        </div>
      </Card>

      {list.loading && <LoadingRows />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {list.data?.students.length === 0 && (
        <EmptyState title="No students match your filter" hint="Try clearing filters or importing a student sheet." />
      )}

      <div className="space-y-2">
        {list.data?.students.map((s) => (
          <Card key={s.student_id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
            <div>
              <p className="font-semibold">
                {s.name} <span className="font-normal text-slate-500">({s.reg_no})</span>
              </p>
              <p className="text-xs text-slate-500">
                Batch: <strong>{s.batch_id ? batchMap.get(s.batch_id) ?? `#${s.batch_id}` : '—'}</strong> · Section:{' '}
                <strong>{s.section_id ? sectionMap.get(s.section_id) ?? `#${s.section_id}` : 'Unsectioned'}</strong> ·
                Semester {s.semester ?? '—'} · CGPA {s.cgpa ?? '—'} · Supervisor:{' '}
                <strong>{s.supervisor ?? 'Unassigned'}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Pill value={s.stage} />
              <select
                aria-label={`Move section for ${s.name}`}
                className={selectCls}
                value={s.section_id ?? 'none'}
                onChange={(e) => moveSection(s.registration_id, e.target.value)}
              >
                <option value="none">No section</option>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    Sec: {sec.name} ({sec.size}/{sec.capacity ?? '∞'})
                  </option>
                ))}
              </select>
              {supervisors.length > 0 && (
                <select
                  aria-label={`Reassign ${s.name}`}
                  className={selectCls}
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      assignSupervisor(s.student_id, Number(e.target.value))
                      e.target.value = ''
                    }
                  }}
                >
                  <option value="">{s.supervisor ? 'Reassign supervisor…' : 'Assign supervisor…'}</option>
                  {supervisors.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name} ({sup.assigned}/{sup.max_students ?? '∞'})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </Card>
        ))}
      </div>

      {list.data && (
        <div className="flex items-center justify-between text-sm">
          <span>{list.data.total} students</span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - 20))}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + 20 >= list.data.total}
              onClick={() => setOffset(offset + 20)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* TAB 2: BULK STUDENT REGISTRATION & IMPORT HISTORY                          */
/* -------------------------------------------------------------------------- */

interface ImportPreview {
  import_id: number
  filename: string
  total: number
  valid: number
  invalid: number
  new_students: number
  existing_students: number
  duplicates: number
  batch_counts: Record<string, number>
  new_batches: string[]
  session: string
  can_commit: boolean
  ignored_columns: string[]
  projected_sections: {
    strategy: string
    capacity: number
    sections: { name: string; size: number; batch_mix: Record<string, number> }[]
  } | null
  rows: {
    row: number
    reg_no: string | null
    name: string | null
    batch: string | null
    action: string | null
    errors: string[]
    warnings: string[]
  }[]
}

interface ImportRunItem {
  id: number
  filename: string
  status: string
  total: number
  valid: number
  invalid: number
  created: number
  linked: number
  by: string | null
  at: string
}

function BulkImportTab({ flash, onDone }: { flash: FlashState; onDone: () => void }) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>('idle')
  const [uploadPct, setUploadPct] = useState(0)
  const [uploadErr, setUploadErr] = useState<string | null>(null)
  const [defaultBatch, setDefaultBatch] = useState('')
  const [sectionCapacity, setSectionCapacity] = useState('35')
  const [strategy, setStrategy] = useState<'mixed' | 'separate'>('separate')
  const [pv, setPv] = useState<ImportPreview | null>(null)
  const [committing, setCommitting] = useState(false)

  const runs = useApi<{ items: ImportRunItem[] }>('/api/coordinator/import/students/runs')

  async function downloadTemplate() {
    try {
      const t = await api<{ filename: string; csv: string }>('/api/coordinator/import/students/template')
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([t.csv], { type: 'text/csv' }))
      a.download = t.filename
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e) {
      flash.fail(e)
    }
  }

  function makeFormData(fileToUpload: File, includeProjection: boolean) {
    const fd = new FormData()
    fd.append('file', fileToUpload)
    if (defaultBatch.trim()) fd.append('default_batch', defaultBatch.trim())
    if (includeProjection) {
      const cap = Number(sectionCapacity)
      if (cap >= 1 && cap <= 500) fd.append('section_capacity', String(cap))
      fd.append('strategy', strategy)
    }
    return fd
  }

  async function runPreview(fileToCheck: File) {
    setUploadStatus('uploading')
    setUploadPct(0)
    setUploadErr(null)
    try {
      const fd = makeFormData(fileToCheck, true)
      const res = await uploadWithProgress<ImportPreview>(
        '/api/coordinator/import/students/preview',
        fd,
        (pct) => setUploadPct(pct)
      )
      setPv(res)
      setUploadStatus('success')
    } catch (e) {
      setPv(null)
      setUploadStatus('error')
      setUploadErr(e instanceof ApiError ? e.message : 'Preview upload failed')
    }
  }

  async function handleCommit() {
    if (!selectedFile) return
    setCommitting(true)
    setUploadStatus('uploading')
    setUploadPct(0)
    setUploadErr(null)
    try {
      const fd = makeFormData(selectedFile, false)
      const r = await uploadWithProgress<{
        import_id: number
        created: number
        linked: number
        registered: number
        session: string
      }>('/api/coordinator/import/students/commit', fd, (pct) => setUploadPct(pct))
      flash.ok(
        `Import committed (Run #${r.import_id}): ${r.created} new students created, ${r.linked} existing students linked (${r.registered} registered in ${r.session}).`
      )
      setPv(null)
      setSelectedFile(null)
      setUploadStatus('idle')
      setUploadPct(0)
      runs.reload()
      onDone()
    } catch (e) {
      setUploadStatus('error')
      setUploadErr(e instanceof ApiError ? e.message : 'Commit failed')
      flash.fail(e)
    } finally {
      setCommitting(false)
    }
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-4 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Bulk Student Registration (CSV / Excel `.xlsx`)</h2>
            <p className="text-xs text-slate-500">
              Validates the entire sheet before writing any database records. Existing students are linked safely without overwriting passwords.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={downloadTemplate}>
            Download Official CSV Template
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <Label>Default Batch Name (if row omits Batch)</Label>
            <Input
              placeholder="e.g. Fall 2022"
              value={defaultBatch}
              onChange={(e) => setDefaultBatch(e.target.value)}
            />
          </div>
          <div>
            <Label>Projected Section Capacity</Label>
            <Input
              type="number"
              min={1}
              max={500}
              value={sectionCapacity}
              onChange={(e) => setSectionCapacity(e.target.value)}
            />
          </div>
          <div>
            <Label>Section Projection Strategy</Label>
            <select
              aria-label="Section Projection Strategy"
              className={`${selectCls} w-full`}
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as 'mixed' | 'separate')}
            >
              <option value="separate">Separate sections per batch</option>
              <option value="mixed">Mixed batches across sections</option>
            </select>
          </div>
        </div>

        <FileUpload
          label="Student Registration Sheet (CSV / Excel .xlsx)"
          accept=".csv,.xlsx"
          allowedExtensions={['csv', 'xlsx']}
          maxSizeMB={5}
          file={selectedFile}
          onFileSelect={(f) => {
            setSelectedFile(f)
            setPv(null)
            setUploadStatus('idle')
            setUploadErr(null)
            if (f) void runPreview(f)
          }}
          status={uploadStatus}
          progress={uploadPct}
          errorMessage={uploadErr}
          successMessage={pv ? `Validated ${pv.total} rows (${pv.valid} valid, ${pv.invalid} invalid).` : undefined}
          onRetry={selectedFile ? () => void runPreview(selectedFile) : undefined}
        />

        {pv && (
          <div className="space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="grid gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">Total / Valid / Invalid</p>
                <p className="text-lg font-semibold">
                  {pv.total} / <span className="text-emerald-600">{pv.valid}</span> /{' '}
                  <span className={pv.invalid > 0 ? 'text-rose-600' : ''}>{pv.invalid}</span>
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">New vs Existing Students</p>
                <p className="text-lg font-semibold">
                  {pv.new_students} new · {pv.existing_students} existing
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">Batches Detected</p>
                <p className="text-xs font-medium">
                  {Object.entries(pv.batch_counts)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(', ') || 'None'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">Projected Sections (cap {sectionCapacity})</p>
                <p className="text-xs font-medium">
                  {pv.projected_sections
                    ? `${pv.projected_sections.sections.length} section(s): ` +
                      pv.projected_sections.sections.map((s) => `${s.name} (${s.size})`).join(', ')
                    : '—'}
                </p>
              </div>
            </div>

            {pv.ignored_columns.length > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Ignored unknown columns: {pv.ignored_columns.join(', ')}
              </p>
            )}

            <div className="max-h-64 overflow-auto rounded-md border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900">
                  <tr>
                    <th className="p-2">Row</th>
                    <th className="p-2">Reg No</th>
                    <th className="p-2">Name</th>
                    <th className="p-2">Batch</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Validation Details</th>
                  </tr>
                </thead>
                <tbody>
                  {pv.rows.map((r) => (
                    <tr key={r.row} className="border-t border-slate-200 dark:border-slate-800">
                      <td className="p-2 font-mono">{r.row}</td>
                      <td className="p-2 font-mono">{r.reg_no ?? '—'}</td>
                      <td className="p-2">{r.name ?? '—'}</td>
                      <td className="p-2">{r.batch ?? '—'}</td>
                      <td className="p-2">
                        <Pill value={r.errors.length ? 'rejected' : 'completed'} />
                      </td>
                      <td className="p-2">
                        {r.errors.length > 0 ? (
                          <span className="font-medium text-rose-700 dark:text-rose-300">{r.errors.join('; ')}</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Valid ({r.action === 'link' ? 'Link existing' : 'Create new'})
                          </span>
                        )}
                        {r.warnings.length > 0 && (
                          <span className="block text-amber-700 dark:text-amber-300">{r.warnings.join('; ')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadFile(
                    `/api/coordinator/import/students/runs/${pv.import_id}/report`,
                    `student_import_run_${pv.import_id}_report.csv`
                  ).catch(flash.fail)
                }
              >
                Download Validation Report CSV
              </Button>
              {pv.can_commit ? (
                <Button size="sm" onClick={handleCommit} disabled={committing}>
                  {committing ? 'Importing…' : `Confirm & Register ${pv.total} Students`}
                </Button>
              ) : (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  Fix all {pv.invalid} invalid row(s) before committing. Download the Validation Report CSV for row-by-row details.
                </p>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card className="space-y-3 p-4 text-sm">
        <h3 className="font-semibold">Recent Student Import Runs</h3>
        {runs.loading && <LoadingRows rows={2} />}
        {runs.data?.items.length === 0 && <p className="text-xs text-slate-500">No import runs recorded yet.</p>}
        {runs.data && runs.data.items.length > 0 && (
          <div className="overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-2">Run</th>
                  <th className="p-2">File</th>
                  <th className="p-2">Status</th>
                  <th className="p-2">Rows (Valid/Invalid)</th>
                  <th className="p-2">Created / Linked</th>
                  <th className="p-2">Timestamp</th>
                  <th className="p-2">Report</th>
                </tr>
              </thead>
              <tbody>
                {runs.data.items.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="p-2 font-mono">#{r.id}</td>
                    <td className="p-2">{r.filename}</td>
                    <td className="p-2">
                      <Pill value={r.status === 'committed' ? 'completed' : 'pending_review'} />
                    </td>
                    <td className="p-2">
                      {r.total} ({r.valid} ok / {r.invalid} err)
                    </td>
                    <td className="p-2">
                      {r.created} new · {r.linked} linked
                    </td>
                    <td className="p-2">{fmtDateTime(r.at)}</td>
                    <td className="p-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadFile(
                            `/api/coordinator/import/students/runs/${r.id}/report`,
                            `import_run_${r.id}_report.csv`
                          ).catch(flash.fail)
                        }
                      >
                        CSV Report
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* TAB 3: BATCHES & SECTIONS (AUTO + MANUAL + REBALANCE + MERGE + HISTORY)    */
/* -------------------------------------------------------------------------- */

interface AutoSectionPreview {
  strategy: string
  capacity: number
  digest: string
  total_students: number
  new_sections: {
    name: string
    batch_id: number | null
    batch_name: string | null
    size: number
    batch_mix: Record<string, number>
  }[]
  fills: {
    section_id: number
    name: string
    added: number
    size_after: number
  }[]
}

function BatchesAndSectionsTab({
  flash,
  batches,
  sections,
  unsectioned,
  onChanged,
}: {
  flash: FlashState
  batches: BatchItem[]
  sections: SectionItem[]
  unsectioned: number
  onChanged: () => void
}) {
  const [batchName, setBatchName] = useState('')
  const [batchTerm, setBatchTerm] = useState('')
  const [batchYear, setBatchYear] = useState('')

  const [strategy, setStrategy] = useState<'separate' | 'mixed'>('separate')
  const [capacity, setCapacity] = useState('35')
  const [autoPv, setAutoPv] = useState<AutoSectionPreview | null>(null)

  const [secName, setSecName] = useState('')
  const [secBatchId, setSecBatchId] = useState('')
  const [secCap, setSecCap] = useState('35')

  const [rebalIds, setRebalIds] = useState<number[]>([])
  const [rebalPv, setRebalPv] = useState<{
    digest: string
    moves: { registration_id: number; from: number; to: number }[]
    sections: { id: number; name: string; before: number; after: number }[]
  } | null>(null)

  const history = useApi<{
    items: {
      id: number
      registration_id: number
      reg_no: string
      from: string | null
      to: string | null
      reason: string | null
      at: string
    }[]
  }>('/api/coordinator/sections/history')

  async function createBatch(e: FormEvent) {
    e.preventDefault()
    if (!batchName.trim()) return
    try {
      await api('/api/coordinator/batches', {
        method: 'POST',
        body: JSON.stringify({
          name: batchName.trim(),
          term: batchTerm.trim() || null,
          year: batchYear ? Number(batchYear) : null,
        }),
      })
      flash.ok(`Batch ${batchName.trim()} created.`)
      setBatchName('')
      setBatchTerm('')
      setBatchYear('')
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function previewAutoSections() {
    try {
      const r = await api<AutoSectionPreview>('/api/coordinator/sections/auto/preview', {
        method: 'POST',
        body: JSON.stringify({
          strategy,
          capacity: Number(capacity) || 35,
        }),
      })
      setAutoPv(r)
    } catch (er) {
      flash.fail(er)
    }
  }

  async function applyAutoSections() {
    if (!autoPv) return
    try {
      const r = await api<{ students_allocated: number; sections_created: number; sections_filled: number }>(
        '/api/coordinator/sections/auto/apply',
        {
          method: 'POST',
          body: JSON.stringify({
            strategy,
            capacity: Number(capacity) || 35,
            plan_digest: autoPv.digest,
          }),
        }
      )
      flash.ok(
        `Auto-sectioning applied: ${r.students_allocated} students allocated (${r.sections_created} new sections created, ${r.sections_filled} existing filled).`
      )
      setAutoPv(null)
      onChanged()
      history.reload()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function createManualSection(e: FormEvent) {
    e.preventDefault()
    if (!secName.trim()) return
    try {
      await api('/api/coordinator/sections', {
        method: 'POST',
        body: JSON.stringify({
          name: secName.trim(),
          batch_id: secBatchId ? Number(secBatchId) : null,
          capacity: Number(secCap) || 35,
        }),
      })
      flash.ok(`Section ${secName.trim()} created.`)
      setSecName('')
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function deleteSection(id: number) {
    try {
      await api(`/api/coordinator/sections/${id}`, { method: 'DELETE' })
      flash.ok('Empty section deleted.')
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function mergeSection(sourceId: number, intoId: number) {
    try {
      const r = await api<{ moved: number }>(`/api/coordinator/sections/${sourceId}/merge`, {
        method: 'POST',
        body: JSON.stringify({ into_section_id: intoId }),
      })
      flash.ok(`Merged section (${r.moved} students moved).`)
      onChanged()
      history.reload()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function previewRebalance() {
    if (rebalIds.length < 2) return
    try {
      const r = await api<{
        digest: string
        moves: { registration_id: number; from: number; to: number }[]
        sections: { id: number; name: string; before: number; after: number }[]
      }>('/api/coordinator/sections/rebalance/preview', {
        method: 'POST',
        body: JSON.stringify({ section_ids: rebalIds }),
      })
      setRebalPv(r)
    } catch (er) {
      flash.fail(er)
    }
  }

  async function applyRebalance() {
    if (!rebalPv) return
    try {
      const r = await api<{ moved: number }>('/api/coordinator/sections/rebalance/apply', {
        method: 'POST',
        body: JSON.stringify({ section_ids: rebalIds, plan_digest: rebalPv.digest }),
      })
      flash.ok(`Rebalanced sections (${r.moved} students moved).`)
      setRebalPv(null)
      onChanged()
      history.reload()
    } catch (er) {
      flash.fail(er)
    }
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-3 p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Academic Batches ({batches.length})</h2>
          <span className="text-xs text-slate-500">Unsectioned students in active session: {unsectioned}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {batches.map((b) => (
            <span
              key={b.id}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium dark:border-slate-800 dark:bg-slate-900"
            >
              {b.name}: {b.students} students ({b.unsectioned} unsectioned) · {b.sections} sections
            </span>
          ))}
        </div>
        <form onSubmit={createBatch} className="flex flex-wrap items-end gap-2 pt-2">
          <div>
            <Label>Batch Name</Label>
            <Input
              placeholder="e.g. Fall 2022"
              value={batchName}
              onChange={(e) => setBatchName(e.target.value)}
              required
            />
          </div>
          <div>
            <Label>Term (optional)</Label>
            <Input placeholder="Fall / Spring" value={batchTerm} onChange={(e) => setBatchTerm(e.target.value)} />
          </div>
          <div>
            <Label>Year (optional)</Label>
            <Input
              type="number"
              min={2000}
              max={2100}
              placeholder="2022"
              value={batchYear}
              onChange={(e) => setBatchYear(e.target.value)}
            />
          </div>
          <Button type="submit" size="sm">
            Create Batch
          </Button>
        </form>
      </Card>

      <Card className="space-y-3 p-4 text-sm">
        <h2 className="font-semibold">Automatic Section Generator</h2>
        <p className="text-xs text-slate-500">
          Deterministic balanced sectioning for unsectioned students. Preview the exact section plan before applying changes.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Grouping Strategy</Label>
            <select
              aria-label="Grouping Strategy"
              className={`${selectCls} w-full`}
              value={strategy}
              onChange={(e) => {
                setStrategy(e.target.value as 'separate' | 'mixed')
                setAutoPv(null)
              }}
            >
              <option value="separate">Option A — Separate sections per batch</option>
              <option value="mixed">Option B — Mixed batches across sections</option>
            </select>
          </div>
          <div>
            <Label>Max Students per Section</Label>
            <Input
              type="number"
              min={1}
              max={500}
              value={capacity}
              onChange={(e) => {
                setCapacity(e.target.value)
                setAutoPv(null)
              }}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={previewAutoSections}>
            Preview Auto-Section Plan
          </Button>
          {autoPv && (
            <Button size="sm" onClick={applyAutoSections}>
              Confirm &amp; Apply ({autoPv.total_students} students into {autoPv.new_sections.length} new /{' '}
              {autoPv.fills.length} existing sections)
            </Button>
          )}
        </div>
        {autoPv && (
          <div className="grid gap-2 pt-2 sm:grid-cols-3">
            {autoPv.new_sections.map((s) => (
              <div key={s.name} className="rounded-md border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                <p className="font-semibold">{s.name}</p>
                <p className="text-slate-500">
                  Batch: {s.batch_name ?? 'Mixed'} · Students: <strong>{s.size}</strong>
                </p>
              </div>
            ))}
            {autoPv.fills.map((f) => (
              <div key={f.section_id} className="rounded-md border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                <p className="font-semibold">{f.name} (existing)</p>
                <p className="text-slate-500">
                  +{f.added} students → {f.size_after} total
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="space-y-4 p-4 text-sm">
        <h2 className="font-semibold">Manual Section Creation &amp; Section Directory</h2>
        <form onSubmit={createManualSection} className="grid gap-2 sm:grid-cols-4">
          <Input
            placeholder="Section Name (e.g. Section A)"
            value={secName}
            onChange={(e) => setSecName(e.target.value)}
            required
          />
          <select
            aria-label="Section Batch"
            className={selectCls}
            value={secBatchId}
            onChange={(e) => setSecBatchId(e.target.value)}
          >
            <option value="">Mixed / No specific batch</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <Input
            type="number"
            min={1}
            max={500}
            placeholder="Capacity"
            value={secCap}
            onChange={(e) => setSecCap(e.target.value)}
          />
          <Button type="submit" size="sm">
            Create Section
          </Button>
        </form>

        {sections.length === 0 ? (
          <EmptyState title="No sections yet" hint="Use the Automatic Section Generator or create one manually above." />
        ) : (
          <div className="space-y-2">
            {sections.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label={`Select ${s.name} for rebalance`}
                    checked={rebalIds.includes(s.id)}
                    onChange={(e) => {
                      setRebalPv(null)
                      setRebalIds((prev) => (e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id)))
                    }}
                  />
                  <div>
                    <p className="text-sm font-semibold">{s.name}</p>
                    <p className="text-slate-500">
                      Batch: {s.batch_name ?? 'Mixed'} · Enrolled: <strong>{s.size}</strong> / {s.capacity ?? '∞'} ·
                      Supervisors:{' '}
                      <strong>
                        {s.supervisors.length > 0
                          ? s.supervisors.map((x) => `${x.name} (${x.students})`).join(', ')
                          : 'Unassigned'}
                      </strong>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {sections.length > 1 && (
                    <select
                      aria-label={`Merge ${s.name} into another section`}
                      className={selectCls}
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          mergeSection(s.id, Number(e.target.value))
                          e.target.value = ''
                        }
                      }}
                    >
                      <option value="">Merge into…</option>
                      {sections
                        .filter((t) => t.id !== s.id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.size}/{t.capacity ?? '∞'})
                          </option>
                        ))}
                    </select>
                  )}
                  {s.size === 0 && (
                    <Button size="sm" variant="outline" onClick={() => deleteSection(s.id)}>
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {sections.length >= 2 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            <Button size="sm" variant="outline" disabled={rebalIds.length < 2} onClick={previewRebalance}>
              Preview Rebalance ({rebalIds.length} selected)
            </Button>
            {rebalPv && (
              <Button size="sm" onClick={applyRebalance}>
                Apply Rebalance ({rebalPv.moves.length} moves)
              </Button>
            )}
          </div>
        )}
      </Card>

      <Card className="space-y-2 p-4 text-sm">
        <h3 className="font-semibold">Section Assignment &amp; Move History</h3>
        {history.data?.items.length === 0 && <p className="text-xs text-slate-500">No section moves recorded yet.</p>}
        {history.data && history.data.items.length > 0 && (
          <div className="max-h-48 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  <th className="p-1.5">Reg No</th>
                  <th className="p-1.5">From</th>
                  <th className="p-1.5">To</th>
                  <th className="p-1.5">Reason</th>
                  <th className="p-1.5">When</th>
                </tr>
              </thead>
              <tbody>
                {history.data.items.slice(0, 25).map((h) => (
                  <tr key={h.id} className="border-b border-slate-100 dark:border-slate-800/50">
                    <td className="p-1.5 font-mono">{h.reg_no}</td>
                    <td className="p-1.5">{h.from ?? 'None'}</td>
                    <td className="p-1.5 font-medium">{h.to ?? 'None'}</td>
                    <td className="p-1.5 text-slate-500">{h.reason}</td>
                    <td className="p-1.5 text-slate-500">{fmtDateTime(h.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* TAB 4: SUPERVISOR ALLOCATION (AUTO + MANUAL + CAPACITY + HISTORY)          */
/* -------------------------------------------------------------------------- */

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

function SupervisorAllocationTab({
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

  async function updateCapacity(supervisorId: number, maxStudents: number | null) {
    try {
      await api(`/api/coordinator/supervisors/${supervisorId}/capacity`, {
        method: 'PUT',
        body: JSON.stringify({ max_students: maxStudents }),
      })
      flash.ok('Supervisor capacity updated.')
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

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
      <AddSupervisor flash={flash} onDone={onChanged} />

      <Card className="space-y-3 p-4 text-sm">
        <h2 className="font-semibold">Faculty Supervisors &amp; Workload Capacity</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {supervisors.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"
            >
              <div>
                <p className="text-sm font-semibold">{s.name}</p>
                <p className="text-slate-500">
                  {s.designation ?? 'Faculty'} · Assigned:{' '}
                  <strong>
                    {s.assigned} / {s.max_students ?? '∞'}
                  </strong>
                </p>
                {s.sections.length > 0 && (
                  <p className="text-slate-500">
                    Sections: {s.sections.map((sec) => `${sec.name} (${sec.students})`).join(', ')}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Label className="mb-0 text-xs">Max:</Label>
                <Input
                  type="number"
                  min={1}
                  max={500}
                  className="h-8 w-20 text-xs"
                  defaultValue={s.max_students ?? ''}
                  placeholder="∞"
                  onBlur={(e) => {
                    const raw = e.target.value.trim()
                    const val = raw === '' ? null : Number(raw)
                    if (val !== s.max_students && (val === null || val >= 1)) updateCapacity(s.id, val)
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </Card>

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
                    {s.name} ({s.size} students)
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

function AddSupervisor({ flash, onDone }: { flash: FlashState; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try {
      await api('/api/coordinator/supervisors', {
        method: 'POST',
        body: JSON.stringify({
          full_name: String(f.get('full_name')),
          email: String(f.get('email')),
          designation: String(f.get('designation') ?? '') || null,
        }),
      })
      flash.ok('Supervisor account created. They sign in with their university Microsoft account.')
      setOpen(false)
      onDone()
    } catch (er) {
      flash.fail(er)
    }
  }
  if (!open)
    return (
      <div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Add Faculty Supervisor
        </Button>
      </div>
    )
  return (
    <Card className="p-4">
      <form onSubmit={submit} className="grid gap-2 text-sm sm:grid-cols-3">
        <Input name="full_name" required minLength={3} placeholder="Full name" aria-label="Full name" />
        <Input name="email" type="email" required placeholder="University email" aria-label="Email" />
        <Input name="designation" placeholder="Designation (optional)" aria-label="Designation" />
        <div className="flex gap-2 sm:col-span-3">
          <Button type="submit">Create</Button>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Close
          </Button>
        </div>
      </form>
    </Card>
  )
}
