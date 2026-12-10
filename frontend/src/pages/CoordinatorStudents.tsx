import { useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronRight,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  GraduationCap,
  History,
  Layers,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react'
import { ConfirmDialog, Modal } from '@/components/Dialog'
import { StudentAvatar } from '@/components/Avatar'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, Pill, selectCls } from '@/components/common'
import { api, ApiError, downloadFile, uploadWithProgress } from '@/lib/api'
import { useApi } from '@/lib/useApi'
import { useFlash, type FlashState } from '@/lib/useFlash'
import type { StudentRow } from '@/lib/useStudents'
import type { BatchItem, SectionItem, SupervisorItem } from '@/pages/CoordinatorSupervisors'
import { hasFlag } from '@/lib/query'

function Label({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <label className={`mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300 ${className}`}>{children}</label>
}

type TabKey = 'directory' | 'batches' | 'sections'

/** Sort academic cohorts from newest/highest to oldest/lowest (e.g. Fall 2025, Spring 2025, Fall 2024, Spring 2024). */
function sortCohortsDesc(cohorts: string[]): string[] {
  const rank = (c: string): number => {
    const s = c.trim()
    const m = s.match(/(fall|autumn|summer|spring|winter|fa|sp|su)\s*[-']?\s*(\d{2,4})/i)
    if (m) {
      let yr = Number(m[2])
      if (yr < 100) yr += 2000
      const term = m[1].toLowerCase()
      const tVal = term.startsWith('fa') || term.startsWith('au') ? 3 : term.startsWith('su') ? 2 : 1
      return yr * 10 + tVal
    }
    const yOnly = s.match(/(\d{4})/)
    return yOnly ? Number(yOnly[1]) * 10 : 0
  }
  return Array.from(new Set(cohorts.filter(Boolean))).sort((a, b) => {
    const diff = rank(b) - rank(a)
    return diff !== 0 ? diff : b.localeCompare(a)
  })
}

interface StudentDetail {
  student_id: number
  registration_id: number | null
  name: string
  email: string
  personal_email: string | null
  phone: string | null
  reg_no: string
  department: string
  academic_cohort: string | null
  semester: number | null
  cgpa: number | null
  stage: string
  batch_id: number | null
  batch_name: string | null
  section_id: number | null
  section_name: string | null
  supervisor_id: number | null
  supervisor_name: string | null
  supervisor_email: string | null
  placement: {
    placement_state: string
    placement_status: string | null
    organisation_name: string | null
    role_title: string | null
    work_mode: string | null
    duration_weeks: number | null
    start_date: string | null
    end_date: string | null
    site_supervisor: {
      name: string | null
      email: string | null
      phone: string | null
    } | null
  }
  confirmed_skills: string[]
}

export function CoordinatorStudents() {
  const [tab, setTab] = useState<TabKey>('directory')
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(null)
  const [selectedSectionId, setSelectedSectionId] = useState<number | null>(null)
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null)

  const [showAddStudent, setShowAddStudent] = useState(false)
  const [showNewBatch, setShowNewBatch] = useState(false)
  const [showNewSectionForBatch, setShowNewSectionForBatch] = useState<number | null | undefined>(undefined)
  const [showBulkImport, setShowBulkImport] = useState(() => hasFlag('import'))

  const flash = useFlash()

  const batches = useApi<{ session: string | null; items: BatchItem[] }>('/api/coordinator/batches')
  const sections = useApi<{ session: string; unsectioned: number; items: SectionItem[] }>('/api/coordinator/sections')
  const supervisors = useApi<{ items: SupervisorItem[] }>('/api/coordinator/supervisors')
  const meta = useApi<{ cohorts?: string[] }>('/api/coordinator/students?limit=1')

  const refreshAll = () => {
    batches.reload()
    sections.reload()
    supervisors.reload()
    meta.reload()
  }

  const batchList = batches.data?.items ?? []
  const sectionList = sections.data?.items ?? []
  const supervisorList = supervisors.data?.items ?? []

  const selectedBatch = selectedBatchId !== null ? batchList.find((b) => b.id === selectedBatchId) ?? null : null
  const selectedSection = selectedSectionId !== null ? sectionList.find((s) => s.id === selectedSectionId) ?? null : null

  const switchTab = (next: TabKey) => {
    setTab(next)
    setSelectedBatchId(null)
    setSelectedSectionId(null)
    setSelectedStudentId(null)
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-slate-900 dark:text-slate-100">
            <GraduationCap className="text-primary dark:text-blue-400" size={26} />
            Student Management &amp; Internship Batches
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage students, active internship batches, sections and assigned faculty supervisors.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setShowAddStudent(true)}>
            <Plus size={15} /> Add Student
          </Button>
          <Button size="sm" onClick={() => setShowNewBatch(true)}>
            <Plus size={15} /> New Batch
          </Button>
          <Button size="sm" variant="outline" onClick={() => setShowBulkImport(true)}>
            <FileSpreadsheet size={15} /> Bulk Import (CSV/Excel)
          </Button>
        </div>
      </div>

      <Flash flash={flash} />

      {/* Three Clean Main Tabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => switchTab('directory')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            tab === 'directory'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Users size={15} /> Student Directory
        </button>
        <button
          type="button"
          onClick={() => switchTab('batches')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            tab === 'batches'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Calendar size={15} /> Internship Batches
        </button>
        <button
          type="button"
          onClick={() => switchTab('sections')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            tab === 'sections'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Layers size={15} /> Sections &amp; Supervisors
        </button>
      </div>

      {/* Dedicated Student Detail Page View (when a student is opened from any tab) */}
      {selectedStudentId !== null ? (
        <StudentDetailView
          studentId={selectedStudentId}
          batches={batchList}
          sections={sectionList}
          supervisors={supervisorList}
          flash={flash}
          onBack={() => setSelectedStudentId(null)}
          onChanged={refreshAll}
        />
      ) : (
        <>
          {tab === 'directory' && (
            <StudentDirectoryTab
              flash={flash}
              batches={batchList}
              cohorts={meta.data?.cohorts ?? []}
              sections={sectionList}
              supervisors={supervisorList}
              onOpenStudent={(id) => setSelectedStudentId(id)}
              onChanged={refreshAll}
            />
          )}

          {tab === 'batches' && (
            selectedBatch ? (
              <BatchDetailView
                batch={selectedBatch}
                allBatches={batchList}
                sections={sectionList.filter((s) => s.batch_id === selectedBatch.id)}
                flash={flash}
                onBack={() => setSelectedBatchId(null)}
                onOpenSection={(sid) => {
                  setTab('sections')
                  setSelectedBatchId(null)
                  setSelectedSectionId(sid)
                }}
                onOpenStudent={(uid) => setSelectedStudentId(uid)}
                onAddSection={() => setShowNewSectionForBatch(selectedBatch.id)}
                onChanged={refreshAll}
              />
            ) : (
              <InternshipBatchesTab
                flash={flash}
                batches={batchList}
                onOpenBatch={(bid) => setSelectedBatchId(bid)}
                onAddBatch={() => setShowNewBatch(true)}
                onAddSectionForBatch={(bid) => setShowNewSectionForBatch(bid)}
                onChanged={refreshAll}
              />
            )
          )}

          {tab === 'sections' && (
            selectedSection ? (
              <SectionDetailView
                section={selectedSection}
                allSections={sectionList}
                batches={batchList}
                supervisors={supervisorList}
                flash={flash}
                onBack={() => setSelectedSectionId(null)}
                onOpenStudent={(uid) => setSelectedStudentId(uid)}
                onChanged={refreshAll}
              />
            ) : (
              <SectionsAndSupervisorsTab
                flash={flash}
                sections={sectionList}
                batches={batchList}
                supervisors={supervisorList}
                onOpenSection={(sid) => setSelectedSectionId(sid)}
                onCreateSection={() => setShowNewSectionForBatch(null)}
                onChanged={refreshAll}
              />
            )
          )}
        </>
      )}

      {/* Modals for Creation & Bulk Import */}
      {showAddStudent && (
        <AddStudentModal
          flash={flash}
          batches={batchList}
          sections={sectionList}
          supervisors={supervisorList}
          onClose={() => setShowAddStudent(false)}
          onDone={() => {
            setShowAddStudent(false)
            refreshAll()
          }}
        />
      )}

      {showNewBatch && (
        <CreateBatchModal
          flash={flash}
          onClose={() => setShowNewBatch(false)}
          onDone={() => {
            setShowNewBatch(false)
            refreshAll()
          }}
        />
      )}

      {showNewSectionForBatch !== undefined && (
        <CreateSectionModal
          defaultBatchId={showNewSectionForBatch}
          batches={batchList}
          supervisors={supervisorList}
          flash={flash}
          onClose={() => setShowNewSectionForBatch(undefined)}
          onDone={() => {
            setShowNewSectionForBatch(undefined)
            refreshAll()
          }}
        />
      )}

      {showBulkImport && (
        <Modal
          open
          title="Bulk Student Registration (CSV / Excel)"
          description="Validate and import student sheets into an internship batch."
          onClose={() => setShowBulkImport(false)}
          maxWidthClass="max-w-3xl"
        >
          <BulkImportPanel
            flash={flash}
            onDone={() => {
              setShowBulkImport(false)
              refreshAll()
            }}
          />
        </Modal>
      )}
    </div>
  )
}

/* ========================================================================== */
/* TAB 1: STUDENT DIRECTORY                                                   */
/* ========================================================================== */

function StudentDirectoryTab({
  flash,
  batches,
  cohorts,
  sections,
  supervisors,
  onOpenStudent,
  onChanged,
}: {
  flash: FlashState
  batches: BatchItem[]
  cohorts: string[]
  sections: SectionItem[]
  supervisors: SupervisorItem[]
  onOpenStudent: (studentId: number) => void
  onChanged: () => void
}) {
  const [q, setQ] = useState('')
  const [batchId, setBatchId] = useState('')
  const [cohort, setCohort] = useState('')
  const [offset, setOffset] = useState(0)

  const [editStudent, setEditStudent] = useState<StudentRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<StudentRow | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  // Show students ONLY after search or filter selection
  const hasSearchOrFilter = Boolean(q.trim() || batchId || cohort)

  const filterParams = new URLSearchParams()
  if (q.trim()) filterParams.set('q', q.trim())
  if (batchId) filterParams.set('batch_id', batchId)
  if (cohort) filterParams.set('cohort', cohort)

  const queryParams = new URLSearchParams(filterParams)
  queryParams.set('limit', '20')
  queryParams.set('offset', String(offset))

  const list = useApi<{ total: number; cohorts?: string[]; students: StudentRow[] }>(
    hasSearchOrFilter ? `/api/coordinator/students?${queryParams.toString()}` : null
  )

  const sortedCohorts = sortCohortsDesc([
    ...cohorts,
    ...(list.data?.cohorts ?? []),
    'Fall 2025',
    'Spring 2025',
    'Fall 2024',
    'Spring 2024',
    'Fall 2023',
    'Spring 2023',
  ])

  async function handleExportFilteredCsv() {
    if (!hasSearchOrFilter) return
    try {
      await downloadFile(`/api/coordinator/export/students?${filterParams.toString()}`, 'filtered_students.csv')
    } catch (e) {
      flash.fail(e)
    }
  }

  async function confirmDeleteStudent() {
    if (!deleteTarget) return
    setDeleteBusy(true)
    try {
      await api(`/api/coordinator/students/${deleteTarget.student_id}`, { method: 'DELETE' })
      flash.ok(`Deleted student "${deleteTarget.name}" (${deleteTarget.reg_no}).`)
      setDeleteTarget(null)
      list.reload()
      onChanged()
    } catch (e) {
      flash.fail(e)
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <section className="space-y-4">
      <Card className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label>Search by Name or Registration No</Label>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-3 text-slate-400" />
              <Input
                aria-label="Search students"
                placeholder="e.g. Ayesha Khan or DEMO-0001"
                className="pl-9"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  setOffset(0)
                }}
              />
            </div>
          </div>
          <div>
            <Label>Filter by Internship Batch</Label>
            <select
              aria-label="Filter by Internship Batch"
              className={`${selectCls} w-full`}
              value={batchId}
              onChange={(e) => {
                setBatchId(e.target.value)
                setOffset(0)
              }}
            >
              <option value="">All internship batches</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Filter by Academic Cohort</Label>
            <select
              aria-label="Filter by Academic Cohort"
              className={`${selectCls} w-full`}
              value={cohort}
              onChange={(e) => {
                setCohort(e.target.value)
                setOffset(0)
              }}
            >
              <option value="">All academic cohorts</option>
              {sortedCohorts.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasSearchOrFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800">
            <span>
              {list.data ? `${list.data.total} student(s) matched your filter.` : 'Searching students…'}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setQ('')
                  setBatchId('')
                  setCohort('')
                  setOffset(0)
                }}
              >
                Clear filters
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!list.data || list.data.total === 0}
                onClick={() => void handleExportFilteredCsv()}
              >
                <Download size={14} /> Export CSV
              </Button>
            </div>
          </div>
        )}
      </Card>

      {!hasSearchOrFilter && (
        <EmptyState
          title="Search or select a filter to view students"
          hint="Enter a student name or registration number, or select an internship batch or academic cohort above."
        />
      )}

      {hasSearchOrFilter && list.loading && <LoadingRows />}
      {hasSearchOrFilter && list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {hasSearchOrFilter && !list.loading && !list.error && list.data?.students.length === 0 && (
        <EmptyState title="No students match your criteria" hint="Try another search query, internship batch, or academic cohort." />
      )}

      {hasSearchOrFilter && list.data && list.data.students.length > 0 && (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Academic Cohort</th>
                  <th className="px-4 py-3">Internship Batch</th>
                  <th className="px-4 py-3">Section</th>
                  <th className="px-4 py-3">Supervisor</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {list.data.students.map((s) => (
                  <tr key={s.student_id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onOpenStudent(s.student_id)}
                        className="text-left font-semibold text-slate-900 hover:text-primary dark:text-slate-100 dark:hover:text-blue-400"
                      >
                        {s.name}
                      </button>
                      <p className="font-mono text-xs text-slate-500">{s.reg_no}</p>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {s.academic_cohort ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {s.batch_name ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {s.section_name ?? 'Unsectioned'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {s.supervisor ?? 'Unassigned'}
                    </td>
                    <td className="px-4 py-3">
                      <Pill value={s.stage} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => onOpenStudent(s.student_id)}>
                          <Eye size={13} /> View
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setEditStudent(s)}>
                          <Edit2 size={13} /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400"
                          onClick={() => setDeleteTarget(s)}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.data.total > 20 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800">
              <span>Showing {offset + 1}–{Math.min(offset + 20, list.data.total)} of {list.data.total}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>
                  Previous
                </Button>
                <Button size="sm" variant="outline" disabled={offset + 20 >= list.data.total} onClick={() => setOffset(offset + 20)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {editStudent !== null && (
        <EditStudentModal
          student={editStudent}
          batches={batches}
          sections={sections}
          supervisors={supervisors}
          flash={flash}
          onClose={() => setEditStudent(null)}
          onSaved={() => {
            setEditStudent(null)
            list.reload()
            onChanged()
          }}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Confirm Student Deletion"
        message={
          deleteTarget
            ? `Permanently delete student "${deleteTarget.name}" (${deleteTarget.reg_no}) and their registration records?`
            : ''
        }
        confirmLabel="Delete Student"
        destructive
        busy={deleteBusy}
        onConfirm={() => void confirmDeleteStudent()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  )
}

/* ========================================================================== */
/* TAB 2: INTERNSHIP BATCHES (ACTIVE BY DEFAULT + PREVIOUS BATCHES TOGGLE)    */
/* ========================================================================== */

function InternshipBatchesTab({
  flash,
  batches,
  onOpenBatch,
  onAddBatch,
  onAddSectionForBatch,
  onChanged,
}: {
  flash: FlashState
  batches: BatchItem[]
  onOpenBatch: (batchId: number) => void
  onAddBatch: () => void
  onAddSectionForBatch: (batchId: number) => void
  onChanged: () => void
}) {
  const [showPrevious, setShowPrevious] = useState(false)
  const [editBatch, setEditBatch] = useState<BatchItem | null>(null)
  const [deleteBatch, setDeleteBatch] = useState<BatchItem | null>(null)
  const [reassignBatchId, setReassignBatchId] = useState('')

  const activeBatches = batches.filter((b) => b.is_active)
  const previousBatches = batches.filter((b) => !b.is_active)
  const visibleBatches = showPrevious ? previousBatches : activeBatches

  async function saveEditBatch(e: FormEvent) {
    e.preventDefault()
    if (!editBatch) return
    try {
      await api(`/api/coordinator/batches/${editBatch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editBatch.name.trim(),
          term: editBatch.term?.trim() || null,
          year: editBatch.year || null,
          is_active: editBatch.is_active,
        }),
      })
      flash.ok(`Batch "${editBatch.name}" updated.`)
      setEditBatch(null)
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function confirmDeleteBatch() {
    if (!deleteBatch) return
    const hasDeps = deleteBatch.students > 0 || deleteBatch.sections > 0
    if (hasDeps && !reassignBatchId) {
      flash.fail(new Error('Select a target internship batch to reassign students and sections before deleting.'))
      return
    }
    try {
      const qs = reassignBatchId ? `?reassign_to_batch_id=${encodeURIComponent(reassignBatchId)}` : ''
      await api(`/api/coordinator/batches/${deleteBatch.id}${qs}`, { method: 'DELETE' })
      flash.ok(`Deleted internship batch "${deleteBatch.name}".`)
      setDeleteBatch(null)
      setReassignBatchId('')
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {showPrevious ? `Previous / Historical Batches (${previousBatches.length})` : `Active Internship Batches (${activeBatches.length})`}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={showPrevious ? 'default' : 'outline'}
            onClick={() => setShowPrevious(!showPrevious)}
          >
            <History size={14} />
            {showPrevious ? 'Back to Active Batch' : `Previous Batches (${previousBatches.length})`}
          </Button>
        </div>
      </div>

      {visibleBatches.length === 0 ? (
        <EmptyState
          title={showPrevious ? 'No previous batches recorded' : 'No active internship batch'}
          hint={showPrevious ? 'Archived or completed batches will appear here.' : 'Create an active internship batch to begin.'}
          action={!showPrevious ? <Button size="sm" onClick={onAddBatch}><Plus size={14} /> New Batch</Button> : undefined}
        />
      ) : (
        <div className="grid gap-4">
          {visibleBatches.map((b) => {
            const cohortKeys = sortCohortsDesc(Object.keys(b.cohorts ?? {}))
            return (
              <Card key={b.id} className="space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenBatch(b.id)}
                      className="group inline-flex items-center gap-1.5 text-left text-lg font-bold text-slate-900 hover:text-primary dark:text-slate-100 dark:hover:text-blue-400"
                    >
                      {b.name}
                      {(b.term || b.year) && (
                        <span className="text-sm font-normal text-slate-500">
                          ({[b.term, b.year].filter(Boolean).join(' ')})
                        </span>
                      )}
                      <ChevronRight size={17} className="text-slate-400 transition group-hover:translate-x-0.5" />
                    </button>
                  </div>
                  <Badge
                    className={
                      b.is_active
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }
                  >
                    {b.is_active ? 'Active Batch · 6–8 Weeks' : 'Historical Batch'}
                  </Badge>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100/80 text-primary dark:bg-blue-950 dark:text-blue-400">
                      <Users size={18} />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{b.students} Students enrolled</p>
                      <p className="text-xs text-slate-500">{b.unsectioned} unsectioned</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100/80 text-primary dark:bg-blue-950 dark:text-blue-400">
                      <BookOpen size={18} />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{b.sections} Sections</p>
                      <p className="text-xs text-slate-500">created</p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
                    <p className="mb-1.5 text-xs font-medium text-slate-500">Academic Cohorts</p>
                    {cohortKeys.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {cohortKeys.map((c) => (
                          <Badge key={c} className="bg-white text-slate-700 shadow-2xs dark:bg-slate-800 dark:text-slate-200">
                            {c} ({b.cohorts?.[c] ?? 0})
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">No cohorts enrolled yet</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => onOpenBatch(b.id)}>
                      <Eye size={14} /> View Batch Details
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setEditBatch({ ...b })}>
                      <Edit2 size={14} /> Edit Batch
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400"
                      onClick={() => {
                        setDeleteBatch(b)
                        setReassignBatchId('')
                      }}
                    >
                      <Trash2 size={14} /> Delete
                    </Button>
                  </div>
                  <Button size="sm" onClick={() => onAddSectionForBatch(b.id)}>
                    <Plus size={14} /> Add Section
                  </Button>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {editBatch && (
        <Modal open title="Edit Internship Batch" onClose={() => setEditBatch(null)}>
          <form onSubmit={saveEditBatch} className="space-y-3 text-sm">
            <div>
              <Label>Batch Name *</Label>
              <Input value={editBatch.name} onChange={(e) => setEditBatch({ ...editBatch, name: e.target.value })} required />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>Term</Label>
                <Input value={editBatch.term ?? ''} onChange={(e) => setEditBatch({ ...editBatch, term: e.target.value })} />
              </div>
              <div>
                <Label>Year</Label>
                <Input
                  type="number"
                  min={2000}
                  max={2100}
                  value={editBatch.year ?? ''}
                  onChange={(e) => setEditBatch({ ...editBatch, year: e.target.value ? Number(e.target.value) : null })}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 pt-1 text-xs">
              <input
                type="checkbox"
                checked={editBatch.is_active}
                onChange={(e) => setEditBatch({ ...editBatch, is_active: e.target.checked })}
              />
              Mark as current Active Internship Batch
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditBatch(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save Batch
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {deleteBatch && (
        <Modal open title={`Delete Internship Batch: ${deleteBatch.name}`} onClose={() => setDeleteBatch(null)} maxWidthClass="max-w-md">
          <div className="space-y-4 text-sm">
            {deleteBatch.students > 0 || deleteBatch.sections > 0 ? (
              <>
                <p className="text-slate-600 dark:text-slate-300">
                  <strong>{deleteBatch.name}</strong> has <strong>{deleteBatch.students} student(s)</strong> and{' '}
                  <strong>{deleteBatch.sections} section(s)</strong>. Select another internship batch to reassign them to before deleting:
                </p>
                <div>
                  <Label>Reassign Dependencies To *</Label>
                  <select
                    aria-label="Reassign batch dependencies"
                    className={`${selectCls} w-full`}
                    value={reassignBatchId}
                    onChange={(e) => setReassignBatchId(e.target.value)}
                  >
                    <option value="">Choose target internship batch…</option>
                    {batches
                      .filter((b) => b.id !== deleteBatch.id)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                </div>
              </>
            ) : (
              <p className="text-slate-600 dark:text-slate-300">
                Delete empty internship batch <strong>{deleteBatch.name}</strong>?
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Button variant="outline" size="sm" onClick={() => setDeleteBatch(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-rose-600 text-white hover:bg-rose-700"
                disabled={(deleteBatch.students > 0 || deleteBatch.sections > 0) && !reassignBatchId}
                onClick={() => void confirmDeleteBatch()}
              >
                {deleteBatch.students > 0 || deleteBatch.sections > 0 ? 'Reassign & Delete' : 'Delete Batch'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}

/* ========================================================================== */
/* BATCH DETAIL VIEW (BREADCRUMBS + BACK NAVIGATION)                          */
/* ========================================================================== */

function BatchDetailView({
  batch,
  allBatches,
  sections,
  flash,
  onBack,
  onOpenSection,
  onOpenStudent,
  onAddSection,
  onChanged,
}: {
  batch: BatchItem
  allBatches: BatchItem[]
  sections: SectionItem[]
  flash: FlashState
  onBack: () => void
  onOpenSection: (sectionId: number) => void
  onOpenStudent: (studentId: number) => void
  onAddSection: () => void
  onChanged: () => void
}) {
  const students = useApi<{
    items: {
      registration_id: number
      student_id: number
      reg_no: string
      academic_cohort: string | null
      semester: number | null
      cgpa: number | null
      name: string
      email: string
      section_id: number | null
      section: string | null
      supervisor: string | null
      stage: string
    }[]
  }>(`/api/coordinator/batches/${batch.id}/students`)

  const [editBatch, setEditBatch] = useState<BatchItem | null>(null)
  const [deleteBatch, setDeleteBatch] = useState(false)
  const [reassignBatchId, setReassignBatchId] = useState('')

  const cohortKeys = sortCohortsDesc(Object.keys(batch.cohorts ?? {}))
  const uniqueSupervisors = Array.from(
    new Set(
      sections
        .map((s) => s.supervisor_name ?? (s.supervisors[0]?.name || null))
        .filter((n): n is string => Boolean(n))
    )
  )

  async function saveEditBatch(e: FormEvent) {
    e.preventDefault()
    if (!editBatch) return
    try {
      await api(`/api/coordinator/batches/${editBatch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editBatch.name.trim(),
          term: editBatch.term?.trim() || null,
          year: editBatch.year || null,
          is_active: editBatch.is_active,
        }),
      })
      flash.ok(`Updated batch "${editBatch.name}".`)
      setEditBatch(null)
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function confirmDelete() {
    const hasDeps = batch.students > 0 || batch.sections > 0
    if (hasDeps && !reassignBatchId) {
      flash.fail(new Error('Select a target batch to reassign dependencies first.'))
      return
    }
    try {
      const qs = reassignBatchId ? `?reassign_to_batch_id=${encodeURIComponent(reassignBatchId)}` : ''
      await api(`/api/coordinator/batches/${batch.id}${qs}`, { method: 'DELETE' })
      flash.ok(`Deleted batch "${batch.name}".`)
      onChanged()
      onBack()
    } catch (er) {
      flash.fail(er)
    }
  }

  return (
    <div className="space-y-5">
      {/* Breadcrumb & Back */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Button size="sm" variant="outline" onClick={onBack}>
            <ArrowLeft size={14} /> Back to Batches
          </Button>
          <span>Internship Batches</span>
          <ChevronRight size={13} />
          <span className="font-semibold text-slate-900 dark:text-slate-100">{batch.name}</span>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditBatch({ ...batch })}>
            <Edit2 size={14} /> Edit Batch
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-rose-200 text-rose-600 hover:bg-rose-50"
            onClick={() => {
              setDeleteBatch(true)
              setReassignBatchId('')
            }}
          >
            <Trash2 size={14} /> Delete Batch
          </Button>
          <Button size="sm" onClick={onAddSection}>
            <Plus size={14} /> Add Section
          </Button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Students</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{batch.students}</p>
          <p className="text-xs text-slate-400">{batch.unsectioned} unsectioned</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Sections</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{sections.length}</p>
          <p className="text-xs text-slate-400">in this batch</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Assigned Supervisors</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{uniqueSupervisors.length}</p>
          <p className="truncate text-xs text-slate-400">{uniqueSupervisors.join(', ') || 'None assigned'}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Academic Cohorts</p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {cohortKeys.length > 0 ? (
              cohortKeys.map((c) => (
                <Badge key={c} className="bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                  {c} ({batch.cohorts?.[c] ?? 0})
                </Badge>
              ))
            ) : (
              <span className="text-xs text-slate-400">None</span>
            )}
          </div>
        </Card>
      </div>

      {/* Sections inside this batch */}
      <Card className="space-y-3 p-5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Sections in {batch.name} ({sections.length})</h3>
        {sections.length === 0 ? (
          <p className="text-xs text-slate-500">No sections created for this batch yet.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {sections.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{s.name}</p>
                  <p className="text-slate-500">
                    Supervisor: <strong>{s.supervisor_name ?? 'Unassigned'}</strong> · Students:{' '}
                    <strong>{s.size}</strong> / {s.capacity ?? '∞'}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => onOpenSection(s.id)}>
                  Open Section
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Enrolled Students Table */}
      <Card className="overflow-hidden p-0">
        <div className="border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Enrolled Students ({students.data?.items.length ?? 0})
          </h3>
        </div>
        {students.loading && <LoadingRows />}
        {students.data && students.data.items.length === 0 && (
          <div className="p-6 text-center text-xs text-slate-500">No students registered in this batch yet.</div>
        )}
        {students.data && students.data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-2.5">Reg No</th>
                  <th className="px-4 py-2.5">Student Name</th>
                  <th className="px-4 py-2.5">Academic Cohort</th>
                  <th className="px-4 py-2.5">Section</th>
                  <th className="px-4 py-2.5">Supervisor</th>
                  <th className="px-4 py-2.5 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {students.data.items.map((st) => (
                  <tr key={st.student_id}>
                    <td className="px-4 py-2.5 font-mono">{st.reg_no}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">{st.name}</td>
                    <td className="px-4 py-2.5">{st.academic_cohort ?? '—'}</td>
                    <td className="px-4 py-2.5">{st.section ?? 'Unsectioned'}</td>
                    <td className="px-4 py-2.5">{st.supervisor ?? 'Unassigned'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Button size="sm" variant="outline" onClick={() => onOpenStudent(st.student_id)}>
                        View Profile
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editBatch && (
        <Modal open title="Edit Internship Batch" onClose={() => setEditBatch(null)}>
          <form onSubmit={saveEditBatch} className="space-y-3 text-sm">
            <div>
              <Label>Batch Name *</Label>
              <Input value={editBatch.name} onChange={(e) => setEditBatch({ ...editBatch, name: e.target.value })} required />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>Term</Label>
                <Input value={editBatch.term ?? ''} onChange={(e) => setEditBatch({ ...editBatch, term: e.target.value })} />
              </div>
              <div>
                <Label>Year</Label>
                <Input
                  type="number"
                  min={2000}
                  max={2100}
                  value={editBatch.year ?? ''}
                  onChange={(e) => setEditBatch({ ...editBatch, year: e.target.value ? Number(e.target.value) : null })}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 pt-1 text-xs">
              <input
                type="checkbox"
                checked={editBatch.is_active}
                onChange={(e) => setEditBatch({ ...editBatch, is_active: e.target.checked })}
              />
              Mark as current Active Internship Batch
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditBatch(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save Batch
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {deleteBatch && (
        <Modal open title={`Delete Internship Batch: ${batch.name}`} onClose={() => setDeleteBatch(false)} maxWidthClass="max-w-md">
          <div className="space-y-4 text-sm">
            {batch.students > 0 || batch.sections > 0 ? (
              <>
                <p className="text-slate-600 dark:text-slate-300">
                  <strong>{batch.name}</strong> has <strong>{batch.students} student(s)</strong> and{' '}
                  <strong>{batch.sections} section(s)</strong>. Select another batch to reassign them to before deleting:
                </p>
                <div>
                  <Label>Reassign Dependencies To *</Label>
                  <select
                    aria-label="Reassign batch dependencies"
                    className={`${selectCls} w-full`}
                    value={reassignBatchId}
                    onChange={(e) => setReassignBatchId(e.target.value)}
                  >
                    <option value="">Choose target internship batch…</option>
                    {allBatches
                      .filter((b) => b.id !== batch.id)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                </div>
              </>
            ) : (
              <p className="text-slate-600 dark:text-slate-300">Delete empty batch <strong>{batch.name}</strong>?</p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Button variant="outline" size="sm" onClick={() => setDeleteBatch(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-rose-600 text-white hover:bg-rose-700"
                disabled={(batch.students > 0 || batch.sections > 0) && !reassignBatchId}
                onClick={() => void confirmDelete()}
              >
                {batch.students > 0 || batch.sections > 0 ? 'Reassign & Delete' : 'Delete Batch'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

/* ========================================================================== */
/* TAB 3: SECTIONS & SUPERVISORS (SIMPLE LIST + MODAL FORMS + DETAIL VIEW)    */
/* ========================================================================== */

function SectionsAndSupervisorsTab({
  flash,
  sections,
  batches,
  supervisors,
  onOpenSection,
  onCreateSection,
  onChanged,
}: {
  flash: FlashState
  sections: SectionItem[]
  batches: BatchItem[]
  supervisors: SupervisorItem[]
  onOpenSection: (sectionId: number) => void
  onCreateSection: () => void
  onChanged: () => void
}) {
  const [editSec, setEditSec] = useState<SectionItem | null>(null)
  const [deleteSec, setDeleteSec] = useState<SectionItem | null>(null)
  const [reassignSecId, setReassignSecId] = useState('')

  async function saveEditSection(e: FormEvent) {
    e.preventDefault()
    if (!editSec) return
    if (!editSec.supervisor_id) {
      flash.fail(new Error('Every section must have an assigned supervisor.'))
      return
    }
    try {
      await api(`/api/coordinator/sections/${editSec.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editSec.name.trim(),
          batch_id: editSec.batch_id,
          supervisor_id: editSec.supervisor_id,
          capacity: editSec.capacity,
        }),
      })
      flash.ok(`Section "${editSec.name}" updated.`)
      setEditSec(null)
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function confirmDeleteSection() {
    if (!deleteSec) return
    if (deleteSec.size > 0 && !reassignSecId) {
      flash.fail(new Error('Select another section to reassign enrolled students before deleting.'))
      return
    }
    try {
      const qs = reassignSecId ? `?reassign_to_section_id=${encodeURIComponent(reassignSecId)}` : ''
      await api(`/api/coordinator/sections/${deleteSec.id}${qs}`, { method: 'DELETE' })
      flash.ok(`Deleted section "${deleteSec.name}".`)
      setDeleteSec(null)
      setReassignSecId('')
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Section Directory ({sections.length} {sections.length === 1 ? 'Section' : 'Sections'})
        </h2>
        <Button size="sm" onClick={onCreateSection}>
          <Plus size={14} /> Create New Section
        </Button>
      </div>

      {sections.length === 0 ? (
        <EmptyState
          title="No sections created yet"
          hint="Click Create New Section to add a section and assign a supervisor."
          action={<Button size="sm" onClick={onCreateSection}><Plus size={14} /> Create New Section</Button>}
        />
      ) : (
        <div className="grid gap-3">
          {sections.map((s) => {
            const cohortKeys = sortCohortsDesc(Object.keys(s.cohorts ?? {}))
            const supName = s.supervisor_name ?? (s.supervisors[0]?.name || 'Unassigned')
            return (
              <Card key={s.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenSection(s.id)}
                      className="text-base font-bold text-slate-900 hover:text-primary dark:text-slate-100 dark:hover:text-blue-400"
                    >
                      {s.name}
                    </button>
                    <span className="text-xs text-slate-500">
                      · Enrolled: <strong className="text-slate-800 dark:text-slate-200">{s.size} / {s.capacity ?? '∞'} students</strong>
                    </span>
                    {s.batch_name && (
                      <Badge className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {s.batch_name}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Supervisor: <strong className="text-slate-800 dark:text-slate-200">{supName}</strong>
                  </p>
                  {cohortKeys.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[11px] text-slate-400">Cohorts:</span>
                      {cohortKeys.map((c) => (
                        <Badge key={c} className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {c} ({s.cohorts?.[c] ?? 0})
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => onOpenSection(s.id)}>
                    <Eye size={14} /> Open Details
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditSec({ ...s })}>
                    <Edit2 size={14} /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400"
                    onClick={() => {
                      setDeleteSec(s)
                      setReassignSecId('')
                    }}
                  >
                    <Trash2 size={14} /> Delete
                  </Button>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {editSec && (
        <Modal open title={`Edit Section: ${editSec.name}`} onClose={() => setEditSec(null)}>
          <form onSubmit={saveEditSection} className="space-y-3 text-sm">
            <div>
              <Label>Section Name *</Label>
              <Input value={editSec.name} onChange={(e) => setEditSec({ ...editSec, name: e.target.value })} required />
            </div>
            <div>
              <Label>Internship Batch</Label>
              <select
                aria-label="Edit section batch"
                className={`${selectCls} w-full`}
                value={editSec.batch_id ?? ''}
                onChange={(e) => setEditSec({ ...editSec, batch_id: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">Mixed / Any batch</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Assigned Supervisor * (one per section in batch)</Label>
              <select
                aria-label="Edit section supervisor"
                className={`${selectCls} w-full`}
                value={editSec.supervisor_id ?? ''}
                onChange={(e) => setEditSec({ ...editSec, supervisor_id: e.target.value ? Number(e.target.value) : null })}
                required
              >
                <option value="">Select supervisor…</option>
                {supervisors.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Max Students Capacity</Label>
              <Input
                type="number"
                min={1}
                max={500}
                value={editSec.capacity ?? ''}
                onChange={(e) => setEditSec({ ...editSec, capacity: e.target.value ? Number(e.target.value) : null })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditSec(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save Section
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {deleteSec && (
        <Modal open title={`Delete Section: ${deleteSec.name}`} onClose={() => setDeleteSec(null)} maxWidthClass="max-w-md">
          <div className="space-y-4 text-sm">
            {deleteSec.size > 0 ? (
              <>
                <p className="text-slate-600 dark:text-slate-300">
                  <strong>{deleteSec.name}</strong> has <strong>{deleteSec.size} student(s)</strong> enrolled. Select another section to reassign them to before deleting:
                </p>
                <div>
                  <Label>Reassign Students To *</Label>
                  <select
                    aria-label="Reassign section students"
                    className={`${selectCls} w-full`}
                    value={reassignSecId}
                    onChange={(e) => setReassignSecId(e.target.value)}
                  >
                    <option value="">Choose target section…</option>
                    {sections
                      .filter((s) => s.id !== deleteSec.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.size}/{s.capacity ?? '∞'})
                        </option>
                      ))}
                  </select>
                </div>
              </>
            ) : (
              <p className="text-slate-600 dark:text-slate-300">Delete empty section <strong>{deleteSec.name}</strong>?</p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Button variant="outline" size="sm" onClick={() => setDeleteSec(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-rose-600 text-white hover:bg-rose-700"
                disabled={deleteSec.size > 0 && !reassignSecId}
                onClick={() => void confirmDeleteSection()}
              >
                {deleteSec.size > 0 ? 'Reassign & Delete' : 'Delete Section'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}

/* ========================================================================== */
/* SECTION DETAIL VIEW (BREADCRUMBS + BACK + STUDENTS & SUPERVISOR INFO)      */
/* ========================================================================== */

function SectionDetailView({
  section,
  allSections,
  batches,
  supervisors,
  flash,
  onBack,
  onOpenStudent,
  onChanged,
}: {
  section: SectionItem
  allSections: SectionItem[]
  batches: BatchItem[]
  supervisors: SupervisorItem[]
  flash: FlashState
  onBack: () => void
  onOpenStudent: (studentId: number) => void
  onChanged: () => void
}) {
  const details = useApi<{
    supervisor: {
      id: number
      name: string
      email: string
      designation: string | null
      phone: string | null
      department: string | null
      max_students: number | null
    } | null
    items: {
      registration_id: number
      student_id: number
      reg_no: string
      academic_cohort: string | null
      semester: number | null
      cgpa: number | null
      name: string
      email: string
      batch: string | null
      supervisor: string | null
      stage: string
    }[]
  }>(`/api/coordinator/sections/${section.id}/students`)

  const [editSec, setEditSec] = useState<SectionItem | null>(null)
  const [deleteSec, setDeleteSec] = useState(false)
  const [reassignSecId, setReassignSecId] = useState('')

  const cohortKeys = sortCohortsDesc(Object.keys(section.cohorts ?? {}))

  async function saveEditSection(e: FormEvent) {
    e.preventDefault()
    if (!editSec) return
    if (!editSec.supervisor_id) {
      flash.fail(new Error('Every section must have an assigned supervisor.'))
      return
    }
    try {
      await api(`/api/coordinator/sections/${editSec.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editSec.name.trim(),
          batch_id: editSec.batch_id,
          supervisor_id: editSec.supervisor_id,
          capacity: editSec.capacity,
        }),
      })
      flash.ok(`Section "${editSec.name}" updated.`)
      setEditSec(null)
      details.reload()
      onChanged()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function confirmDelete() {
    if (section.size > 0 && !reassignSecId) {
      flash.fail(new Error('Select a target section to reassign students first.'))
      return
    }
    try {
      const qs = reassignSecId ? `?reassign_to_section_id=${encodeURIComponent(reassignSecId)}` : ''
      await api(`/api/coordinator/sections/${section.id}${qs}`, { method: 'DELETE' })
      flash.ok(`Section "${section.name}" deleted.`)
      onChanged()
      onBack()
    } catch (er) {
      flash.fail(er)
    }
  }

  const sup = details.data?.supervisor

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Button size="sm" variant="outline" onClick={onBack}>
            <ArrowLeft size={14} /> Back to Sections
          </Button>
          <span>Sections &amp; Supervisors</span>
          <ChevronRight size={13} />
          <span className="font-semibold text-slate-900 dark:text-slate-100">{section.name}</span>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditSec({ ...section })}>
            <Edit2 size={14} /> Edit Section
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-rose-200 text-rose-600 hover:bg-rose-50"
            onClick={() => {
              setDeleteSec(true)
              setReassignSecId('')
            }}
          >
            <Trash2 size={14} /> Delete Section
          </Button>
        </div>
      </div>

      {/* Section & Assigned Supervisor Info Cards */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="space-y-2 p-4 text-xs">
          <p className="font-semibold uppercase tracking-wider text-slate-400">Section Overview</p>
          <p className="text-lg font-bold text-slate-900 dark:text-slate-100">{section.name}</p>
          <p className="text-slate-600 dark:text-slate-400">
            Internship Batch: <strong>{section.batch_name ?? 'Mixed'}</strong> · Enrolled:{' '}
            <strong>{section.size} / {section.capacity ?? '∞'} students</strong>
          </p>
          {cohortKeys.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {cohortKeys.map((c) => (
                <Badge key={c} className="bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                  {c} ({section.cohorts?.[c] ?? 0})
                </Badge>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-2 p-4 text-xs">
          <p className="font-semibold uppercase tracking-wider text-slate-400">Assigned Faculty Supervisor</p>
          {sup ? (
            <>
              <p className="flex items-center gap-1.5 text-lg font-bold text-slate-900 dark:text-slate-100">
                <UserCheck size={17} className="text-primary dark:text-blue-400" />
                {sup.name}
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                {sup.designation ?? 'Faculty Supervisor'} · {sup.department ?? 'Software Engineering'}
              </p>
              <p className="text-slate-500">
                {sup.email} {sup.phone ? `· ${sup.phone}` : ''}
              </p>
            </>
          ) : (
            <p className="text-slate-500">
              {section.supervisor_name ?? 'No supervisor assigned yet. Click Edit Section to assign one.'}
            </p>
          )}
        </Card>
      </div>

      {/* Students in Section */}
      <Card className="overflow-hidden p-0">
        <div className="border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Students in {section.name} ({details.data?.items.length ?? 0})
          </h3>
        </div>
        {details.loading && <LoadingRows />}
        {details.data && details.data.items.length === 0 && (
          <div className="p-6 text-center text-xs text-slate-500">No students enrolled in this section yet.</div>
        )}
        {details.data && details.data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="px-4 py-2.5">Reg No</th>
                  <th className="px-4 py-2.5">Student Name</th>
                  <th className="px-4 py-2.5">Academic Cohort</th>
                  <th className="px-4 py-2.5">Sem / CGPA</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {details.data.items.map((st) => (
                  <tr key={st.student_id}>
                    <td className="px-4 py-2.5 font-mono">{st.reg_no}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                      {st.name}
                      <span className="block text-[11px] font-normal text-slate-400">{st.email}</span>
                    </td>
                    <td className="px-4 py-2.5">{st.academic_cohort ?? '—'}</td>
                    <td className="px-4 py-2.5">
                      Sem {st.semester ?? '—'} · {st.cgpa ?? '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <Pill value={st.stage} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button size="sm" variant="outline" onClick={() => onOpenStudent(st.student_id)}>
                        View Profile
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editSec && (
        <Modal open title={`Edit Section: ${editSec.name}`} onClose={() => setEditSec(null)}>
          <form onSubmit={saveEditSection} className="space-y-3 text-sm">
            <div>
              <Label>Section Name *</Label>
              <Input value={editSec.name} onChange={(e) => setEditSec({ ...editSec, name: e.target.value })} required />
            </div>
            <div>
              <Label>Internship Batch</Label>
              <select
                aria-label="Edit section batch"
                className={`${selectCls} w-full`}
                value={editSec.batch_id ?? ''}
                onChange={(e) => setEditSec({ ...editSec, batch_id: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">Mixed / Any batch</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Assigned Supervisor *</Label>
              <select
                aria-label="Edit section supervisor"
                className={`${selectCls} w-full`}
                value={editSec.supervisor_id ?? ''}
                onChange={(e) => setEditSec({ ...editSec, supervisor_id: e.target.value ? Number(e.target.value) : null })}
                required
              >
                <option value="">Select supervisor…</option>
                {supervisors.map((supItem) => (
                  <option key={supItem.id} value={supItem.id}>
                    {supItem.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Max Students Capacity</Label>
              <Input
                type="number"
                min={1}
                max={500}
                value={editSec.capacity ?? ''}
                onChange={(e) => setEditSec({ ...editSec, capacity: e.target.value ? Number(e.target.value) : null })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditSec(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save Section
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {deleteSec && (
        <Modal open title={`Delete Section: ${section.name}`} onClose={() => setDeleteSec(false)} maxWidthClass="max-w-md">
          <div className="space-y-4 text-sm">
            {section.size > 0 ? (
              <>
                <p className="text-slate-600 dark:text-slate-300">
                  <strong>{section.name}</strong> has <strong>{section.size} student(s)</strong> enrolled. Select another section to reassign them to before deleting:
                </p>
                <div>
                  <Label>Reassign Students To *</Label>
                  <select
                    aria-label="Reassign section students"
                    className={`${selectCls} w-full`}
                    value={reassignSecId}
                    onChange={(e) => setReassignSecId(e.target.value)}
                  >
                    <option value="">Choose target section…</option>
                    {allSections
                      .filter((s) => s.id !== section.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.size}/{s.capacity ?? '∞'})
                        </option>
                      ))}
                  </select>
                </div>
              </>
            ) : (
              <p className="text-slate-600 dark:text-slate-300">Delete empty section <strong>{section.name}</strong>?</p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Button variant="outline" size="sm" onClick={() => setDeleteSec(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-rose-600 text-white hover:bg-rose-700"
                disabled={section.size > 0 && !reassignSecId}
                onClick={() => void confirmDelete()}
              >
                {section.size > 0 ? 'Reassign & Delete' : 'Delete Section'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

/* ========================================================================== */
/* STUDENT DETAIL PAGE VIEW (BREADCRUMBS + BACK NAVIGATION)                   */
/* ========================================================================== */

function StudentDetailView({
  studentId,
  batches,
  sections,
  supervisors,
  flash,
  onBack,
  onChanged,
}: {
  studentId: number
  batches: BatchItem[]
  sections: SectionItem[]
  supervisors: SupervisorItem[]
  flash: FlashState
  onBack: () => void
  onChanged: () => void
}) {
  const { data, loading, error, reload } = useApi<StudentDetail>(`/api/coordinator/students/${studentId}`)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)

  async function confirmDelete() {
    if (!data) return
    setBusy(true)
    try {
      await api(`/api/coordinator/students/${data.student_id}`, { method: 'DELETE' })
      flash.ok(`Deleted student "${data.name}" (${data.reg_no}).`)
      onChanged()
      onBack()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Button size="sm" variant="outline" onClick={onBack}>
            <ArrowLeft size={14} /> Back
          </Button>
          <span>Students</span>
          <ChevronRight size={13} />
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {data ? `${data.name} (${data.reg_no})` : 'Student Profile'}
          </span>
        </div>
        {data && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              <Edit2 size={14} /> Edit Profile
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-rose-200 text-rose-600 hover:bg-rose-50"
              onClick={() => setDeleting(true)}
            >
              <Trash2 size={14} /> Delete
            </Button>
          </div>
        )}
      </div>

      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="space-y-3 p-5 text-xs lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <StudentAvatar studentId={data.student_id} name={data.name} size={64} className="rounded-2xl" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{data.name}</h2>
                  <p className="font-mono text-slate-500">{data.reg_no} · {data.department}</p>
                </div>
              </div>
              <Pill value={data.stage} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-slate-400">University &amp; Personal Email</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100">{data.email}</p>
                {data.personal_email && <p className="text-slate-500">Personal: {data.personal_email}</p>}
              </div>
              <div>
                <p className="text-slate-400">Phone &amp; Academics</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100">{data.phone ?? 'No phone listed'}</p>
                <p className="text-slate-500">Semester {data.semester ?? '—'} · CGPA {data.cgpa ?? '—'}</p>
              </div>
              <div>
                <p className="text-slate-400">Academic Cohort</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100">{data.academic_cohort ?? 'Not specified'}</p>
              </div>
              <div>
                <p className="text-slate-400">Internship Batch &amp; Section</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {data.batch_name ?? 'No batch'} · {data.section_name ?? 'Unsectioned'}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-slate-400">Assigned Faculty Supervisor</p>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {data.supervisor_name ?? 'Unassigned'}
                  {data.supervisor_email ? ` (${data.supervisor_email})` : ''}
                </p>
              </div>
            </div>
          </Card>

          <Card className="space-y-3 p-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Placement Details</h3>
              <Pill value={data.placement.placement_state} />
            </div>
            {data.placement.organisation_name ? (
              <dl className="space-y-2">
                <div>
                  <dt className="text-slate-400">Organisation &amp; Role</dt>
                  <dd className="font-semibold text-slate-900 dark:text-slate-100">
                    {data.placement.organisation_name} — {data.placement.role_title ?? 'Intern'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Work Mode &amp; Dates</dt>
                  <dd className="font-medium">
                    {data.placement.work_mode ?? '—'} · {data.placement.start_date ?? '—'} to {data.placement.end_date ?? '—'}
                  </dd>
                </div>
                {data.placement.site_supervisor?.name && (
                  <div>
                    <dt className="text-slate-400">Site Supervisor</dt>
                    <dd className="font-medium">
                      {data.placement.site_supervisor.name} ({data.placement.site_supervisor.email ?? 'no email'})
                    </dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="text-slate-500">No verified placement recorded yet.</p>
            )}

            {data.confirmed_skills.length > 0 && (
              <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <p className="mb-1.5 text-slate-400">Confirmed CV Skills</p>
                <div className="flex flex-wrap gap-1.5">
                  {data.confirmed_skills.map((sk) => (
                    <Badge key={sk} className="bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                      {sk}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {editing && data && (
        <EditStudentModal
          student={{
            student_id: data.student_id,
            registration_id: data.registration_id ?? 0,
            name: data.name,
            email: data.email,
            phone: data.phone,
            reg_no: data.reg_no,
            academic_cohort: data.academic_cohort,
            semester: data.semester,
            cgpa: data.cgpa,
            stage: data.stage,
            batch_id: data.batch_id,
            section_id: data.section_id,
            supervisor_id: data.supervisor_id,
            supervisor: data.supervisor_name,
          }}
          batches={batches}
          sections={sections}
          supervisors={supervisors}
          flash={flash}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            reload()
            onChanged()
          }}
        />
      )}

      <ConfirmDialog
        open={deleting}
        title="Confirm Student Deletion"
        message={data ? `Permanently delete student "${data.name}" (${data.reg_no})?` : ''}
        confirmLabel="Delete Student"
        destructive
        busy={busy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(false)}
      />
    </div>
  )
}

/* ========================================================================== */
/* MODALS: CREATE BATCH, CREATE SECTION, ADD/EDIT STUDENT, BULK IMPORT        */
/* ========================================================================== */

function CreateBatchModal({
  flash,
  onClose,
  onDone,
}: {
  flash: FlashState
  onClose: () => void
  onDone: () => void
}) {
  const [name, setName] = useState('')
  const [term, setTerm] = useState('')
  const [year, setYear] = useState('2026')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await api('/api/coordinator/batches', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          term: term.trim() || null,
          year: year ? Number(year) : null,
        }),
      })
      flash.ok(`Internship batch "${name.trim()}" created.`)
      onDone()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title="Create New Internship Batch" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <div>
          <Label>Internship Batch Name *</Label>
          <Input placeholder="e.g. Summer Internship 2026" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Term</Label>
            <Input placeholder="Summer / Fall / Spring" value={term} onChange={(e) => setTerm(e.target.value)} />
          </div>
          <div>
            <Label>Year</Label>
            <Input type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(e.target.value)} />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Creating…' : 'Create Batch'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function CreateSectionModal({
  defaultBatchId,
  batches,
  supervisors,
  flash,
  onClose,
  onDone,
}: {
  defaultBatchId: number | null
  batches: BatchItem[]
  supervisors: SupervisorItem[]
  flash: FlashState
  onClose: () => void
  onDone: () => void
}) {
  const activeBatch = batches.find((b) => b.is_active)
  const [batchId, setBatchId] = useState(
    defaultBatchId ? String(defaultBatchId) : activeBatch ? String(activeBatch.id) : ''
  )
  const [name, setName] = useState('')
  const [supId, setSupId] = useState('')
  const [capacity, setCapacity] = useState('35')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    if (!supId) {
      flash.fail(new Error('Every section must have an assigned supervisor.'))
      return
    }
    setBusy(true)
    try {
      await api('/api/coordinator/sections', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          batch_id: batchId ? Number(batchId) : null,
          supervisor_id: Number(supId),
          capacity: Number(capacity) || 35,
        }),
      })
      flash.ok(`Section "${name.trim()}" created.`)
      onDone()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title="Create New Section" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <Label>Internship Batch</Label>
          <select aria-label="Batch Selector" className={`${selectCls} w-full`} value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">Mixed / Any batch</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Section Name *</Label>
          <Input placeholder="e.g. Section C" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <Label>Supervisor * (one per section in batch)</Label>
          <select
            aria-label="Assign Supervisor"
            className={`${selectCls} w-full`}
            value={supId}
            onChange={(e) => setSupId(e.target.value)}
            required
          >
            <option value="">Assign Supervisor</option>
            {supervisors.map((sup) => (
              <option key={sup.id} value={sup.id}>
                {sup.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Max Students</Label>
          <Input type="number" min={1} max={500} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 sm:col-span-2 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Creating…' : 'Create Section'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function AddStudentModal({
  flash,
  batches,
  sections,
  supervisors,
  onClose,
  onDone,
}: {
  flash: FlashState
  batches: BatchItem[]
  sections: SectionItem[]
  supervisors: SupervisorItem[]
  onClose: () => void
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const val = (k: string) => String(f.get(k) ?? '').trim()
    setBusy(true)
    try {
      await api('/api/coordinator/students', {
        method: 'POST',
        body: JSON.stringify({
          full_name: val('full_name'),
          reg_no: val('reg_no'),
          email: val('email'),
          phone: val('phone') || null,
          personal_email: val('personal_email') || null,
          department: val('department') || 'Software Engineering',
          academic_cohort: val('academic_cohort') || null,
          semester: val('semester') ? Number(val('semester')) : null,
          cgpa: val('cgpa') ? Number(val('cgpa')) : null,
          batch_id: val('batch_id') ? Number(val('batch_id')) : null,
          section_id: val('section_id') ? Number(val('section_id')) : null,
          supervisor_id: val('supervisor_id') ? Number(val('supervisor_id')) : null,
        }),
      })
      flash.ok('Student account and registration created.')
      onDone()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open title="Add Student" onClose={onClose} maxWidthClass="max-w-2xl">
      <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <Label>Full Name *</Label>
          <Input name="full_name" required minLength={2} placeholder="Ali Raza" />
        </div>
        <div>
          <Label>Registration No *</Label>
          <Input name="reg_no" required minLength={3} placeholder="BSE241001" />
        </div>
        <div>
          <Label>University Email *</Label>
          <Input name="email" type="email" required placeholder="bse241001@cust.edu.pk" />
        </div>
        <div>
          <Label>Academic Cohort (Intake)</Label>
          <Input name="academic_cohort" placeholder="e.g. Fall 2024 or Spring 2024" />
        </div>
        <div>
          <Label>Internship Batch</Label>
          <select name="batch_id" className={`${selectCls} w-full`}>
            <option value="">— Select internship batch —</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Section</Label>
          <select name="section_id" className={`${selectCls} w-full`}>
            <option value="">— Select section —</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Assigned Supervisor</Label>
          <select name="supervisor_id" className={`${selectCls} w-full`}>
            <option value="">— Use section supervisor —</option>
            {supervisors.map((sup) => (
              <option key={sup.id} value={sup.id}>
                {sup.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Phone</Label>
          <Input name="phone" pattern="[0-9+\-\s\(\)]*" maxLength={30} title="Use digits, spaces, +, - and brackets only." data-label="Phone number" placeholder="+92-300-..." />
        </div>
        <div>
          <Label>Semester</Label>
          <Input name="semester" type="number" min={1} max={12} defaultValue={7} />
        </div>
        <div>
          <Label>CGPA</Label>
          <Input name="cgpa" type="number" step="0.01" min={0} max={4} placeholder="3.45" />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 sm:col-span-2 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Creating…' : 'Create Student'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function EditStudentModal({
  student,
  batches,
  sections,
  supervisors,
  flash,
  onClose,
  onSaved,
}: {
  student: StudentRow
  batches: BatchItem[]
  sections: SectionItem[]
  supervisors: SupervisorItem[]
  flash: FlashState
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(student.name)
  const [regNo, setRegNo] = useState(student.reg_no)
  const [email, setEmail] = useState(student.email ?? '')
  const [phone, setPhone] = useState(student.phone ?? '')
  const [cohort, setCohort] = useState(student.academic_cohort ?? '')
  const [semester, setSemester] = useState(student.semester !== null ? String(student.semester) : '')
  const [cgpa, setCgpa] = useState(student.cgpa !== null ? String(student.cgpa) : '')
  const [batchId, setBatchId] = useState(student.batch_id ? String(student.batch_id) : '')
  const [sectionId, setSectionId] = useState(student.section_id ? String(student.section_id) : '')
  const [supervisorId, setSupervisorId] = useState(student.supervisor_id ? String(student.supervisor_id) : '')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/api/coordinator/students/${student.student_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: name.trim(),
          reg_no: regNo.trim(),
          email: email.trim() || undefined,
          phone: phone.trim() || null,
          academic_cohort: cohort.trim() || null,
          semester: semester.trim() ? Number(semester) : null,
          cgpa: cgpa.trim() ? Number(cgpa) : null,
          batch_id: batchId ? Number(batchId) : null,
          section_id: sectionId ? Number(sectionId) : null,
          supervisor_id: supervisorId ? Number(supervisorId) : undefined,
        }),
      })
      flash.ok(`Updated student "${name.trim()}".`)
      onSaved()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title={`Edit Student — ${student.name}`} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <Label>Full Name *</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
        </div>
        <div>
          <Label>Registration No *</Label>
          <Input value={regNo} onChange={(e) => setRegNo(e.target.value)} required minLength={3} />
        </div>
        <div>
          <Label>University Email *</Label>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <Label>Phone</Label>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} pattern="[0-9+\-\s\(\)]*" maxLength={30} title="Use digits, spaces, +, - and brackets only." data-label="Phone number" placeholder="+92-300-..." />
        </div>
        <div>
          <Label>Academic Cohort (Intake)</Label>
          <Input value={cohort} onChange={(e) => setCohort(e.target.value)} placeholder="e.g. Fall 2024 or Spring 2024" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label>Semester</Label>
            <Input type="number" min={1} max={12} value={semester} onChange={(e) => setSemester(e.target.value)} />
          </div>
          <div>
            <Label>CGPA</Label>
            <Input type="number" step="0.01" min={0} max={4} value={cgpa} onChange={(e) => setCgpa(e.target.value)} />
          </div>
        </div>
        <div>
          <Label>Internship Batch</Label>
          <select aria-label="Edit student batch" className={`${selectCls} w-full`} value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">No batch</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Section</Label>
          <select aria-label="Edit student section" className={`${selectCls} w-full`} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            <option value="">Unsectioned</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <Label>Assigned Supervisor</Label>
          <select aria-label="Edit student supervisor" className={`${selectCls} w-full`} value={supervisorId} onChange={(e) => setSupervisorId(e.target.value)}>
            <option value="">— Keep current or assign via section —</option>
            {supervisors.map((sup) => (
              <option key={sup.id} value={sup.id}>
                {sup.name}
              </option>
            ))}
          </select>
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

function BulkImportPanel({ flash, onDone }: { flash: FlashState; onDone: () => void }) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>('idle')
  const [uploadPct, setUploadPct] = useState(0)
  const [uploadErr, setUploadErr] = useState<string | null>(null)
  const [defaultBatch, setDefaultBatch] = useState('Summer Internship 2026')
  const [pv, setPv] = useState<ImportPreview | null>(null)
  const [committing, setCommitting] = useState(false)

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

  function makeFormData(fileToUpload: File) {
    const fd = new FormData()
    fd.append('file', fileToUpload)
    if (defaultBatch.trim()) fd.append('default_batch', defaultBatch.trim())
    return fd
  }

  async function runPreview(fileToCheck: File) {
    setUploadStatus('uploading')
    setUploadPct(0)
    setUploadErr(null)
    try {
      const res = await uploadWithProgress<ImportPreview>(
        '/api/coordinator/import/students/preview',
        makeFormData(fileToCheck),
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
      const r = await uploadWithProgress<{
        import_id: number
        created: number
        linked: number
        registered: number
        session: string
      }>('/api/coordinator/import/students/commit', makeFormData(selectedFile), (pct) => setUploadPct(pct))
      flash.ok(`Imported ${r.registered} students (${r.created} new, ${r.linked} linked).`)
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
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-64">
          <Label>Default Batch / Cohort Name</Label>
          <Input value={defaultBatch} onChange={(e) => setDefaultBatch(e.target.value)} placeholder="Summer Internship 2026" />
        </div>
        <Button size="sm" variant="outline" onClick={downloadTemplate}>
          <Download size={14} /> Official CSV Template
        </Button>
      </div>

      <FileUpload
        label="Student Sheet (CSV / Excel .xlsx)"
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
        <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="max-h-56 overflow-auto rounded-md border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900">
                <tr>
                  <th className="p-2">Row</th>
                  <th className="p-2">Reg No</th>
                  <th className="p-2">Name</th>
                  <th className="p-2">Cohort / Batch</th>
                  <th className="p-2">Result</th>
                </tr>
              </thead>
              <tbody>
                {pv.rows.map((r) => (
                  <tr key={r.row} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="p-2 font-mono">{r.row}</td>
                    <td className="p-2 font-mono">{r.reg_no ?? '—'}</td>
                    <td className="p-2">{r.name ?? '—'}</td>
                    <td className="p-2">{r.batch ?? '—'}</td>
                    <td className="p-2">
                      {r.errors.length > 0 ? (
                        <span className="text-rose-600">{r.errors.join('; ')}</span>
                      ) : (
                        <span className="text-emerald-600">Valid</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            {pv.can_commit ? (
              <Button size="sm" onClick={handleCommit} disabled={committing}>
                {committing ? 'Importing…' : `Confirm & Register ${pv.total} Students`}
              </Button>
            ) : (
              <p className="text-xs text-rose-600">Fix {pv.invalid} invalid row(s) before committing.</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
