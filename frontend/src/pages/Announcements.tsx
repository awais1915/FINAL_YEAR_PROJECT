import { useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Megaphone,
  Plus,
  Trash2,
} from 'lucide-react'
import { ConfirmDialog, Modal } from '@/components/Dialog'
import { FileUpload } from '@/components/FileUpload'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, areaCls, selectCls } from '@/components/common'
import { api, downloadFile, uploadWithProgress } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

const CATEGORIES = [
  ['all', 'All Categories'],
  ['academic', 'Academic Updates'],
  ['assignment', 'Assignments'],
  ['weekly_submission', 'Weekly Submissions'],
  ['meeting', 'Meetings'],
  ['internship', 'Internship Updates'],
  ['general', 'General Notices'],
] as const

const CATEGORY_LABEL: Record<string, string> = {
  academic: 'Academic Updates',
  assignment: 'Assignments',
  weekly_submission: 'Weekly Submissions',
  meeting: 'Meetings',
  internship: 'Internship Updates',
  general: 'General Notices',
}

interface AnnouncementItem {
  id: number
  title: string
  body: string
  audience: string
  category: string
  priority: string
  section_id: number | null
  section_name: string | null
  author_id: number | null
  author_name: string
  author_role: string
  has_attachment: boolean
  attachment_name: string | null
  read: boolean
  created_at: string
}

export function Announcements() {
  const { user } = useAuth()
  const [catFilter, setCatFilter] = useState('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const query = catFilter !== 'all' ? `?category=${encodeURIComponent(catFilter)}` : ''
  const { data, error, loading, reload } = useApi<{ items: AnnouncementItem[] }>(`/api/announcements${query}`)
  const sections = useApi<{ items: { id: number; name: string; students: number }[] }>(
    user?.role === 'supervisor' || user?.role === 'coordinator' ? '/api/supervisor/sections' : null
  )
  const flash = useFlash()
  const isStaff = user?.role === 'coordinator' || user?.role === 'supervisor'

  async function markRead(id: number) {
    try {
      await api(`/api/announcements/${id}/read`, { method: 'POST' })
      reload()
    } catch (er) {
      flash.fail(er)
    }
  }

  async function confirmDelete() {
    if (deleteId === null) return
    setBusy(true)
    try {
      await api(`/api/announcements/${deleteId}`, { method: 'DELETE' })
      flash.ok('Announcement deleted.')
      setDeleteId(null)
      reload()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Megaphone className="text-primary dark:text-blue-400" size={22} />}
        title="Announcements"
        hint="Official academic updates, assignment notices, and internship announcements scoped to your role and section."
        action={
          isStaff ? (
            <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
              <Plus size={15} /> Publish Announcement
            </Button>
          ) : undefined
        }
      />

      <Flash flash={flash} />

      {/* Category Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map(([key, lbl]) => (
          <Button
            key={key}
            size="sm"
            variant={catFilter === key ? 'default' : 'outline'}
            onClick={() => setCatFilter(key)}
            className="text-xs"
          >
            {lbl}
          </Button>
        ))}
      </div>

      {loading && <LoadingRows rows={2} />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!loading && !error && data?.items.length === 0 && (
        <EmptyState
          title="No announcements found"
          hint="Announcements from the Internship Coordinator and your assigned Supervisor appear here."
        />
      )}

      <div className="space-y-3">
        {data?.items.map((a) => {
          const canDelete =
            user?.role === 'coordinator' || (user?.role === 'supervisor' && a.author_id === user.id)
          const isImportant = a.priority === 'important'

          return (
            <Card
              key={a.id}
              className={`space-y-3 p-5 text-sm ${
                isImportant
                  ? 'border-amber-300 dark:border-amber-800/70'
                  : !a.read && user?.role === 'student'
                    ? 'border-primary/40'
                    : ''
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{a.title}</h2>
                    {isImportant && (
                      <Badge className="bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300">
                        <AlertTriangle size={11} className="mr-1" /> Important
                      </Badge>
                    )}
                    <Badge className="bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                      {CATEGORY_LABEL[a.category] ?? a.category}
                    </Badge>
                    {a.section_name && <Badge>{a.section_name}</Badge>}
                    {a.read ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 size={12} /> Read
                      </span>
                    ) : (
                      <Badge className="bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                        New
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Posted by <strong>{a.author_name}</strong> ({a.author_role}) · {fmtDateTime(a.created_at)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {a.has_attachment && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadFile(
                          `/api/announcements/${a.id}/attachment`,
                          a.attachment_name ?? `announcement-${a.id}`
                        ).catch(flash.fail)
                      }
                      className="h-8 gap-1 text-xs"
                    >
                      <Download size={13} /> {a.attachment_name ?? 'Attachment'}
                    </Button>
                  )}
                  {!a.read && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void markRead(a.id)}
                      className="h-8 gap-1 text-xs"
                    >
                      <CheckCircle2 size={13} /> Mark as Read
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDeleteId(a.id)}
                      className="h-8 gap-1 text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400"
                    >
                      <Trash2 size={13} /> Delete
                    </Button>
                  )}
                </div>
              </div>

              <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">{a.body}</p>
            </Card>
          )
        })}
      </div>

      {/* Create Announcement Modal */}
      {isStaff && (
        <PublishAnnouncementModal
          open={createOpen}
          role={user.role}
          sections={sections.data?.items ?? []}
          flash={flash}
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false)
            reload()
          }}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deleteId !== null}
        title="Delete Announcement"
        message="Are you sure you want to delete this announcement?"
        confirmLabel="Delete Announcement"
        destructive
        busy={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  )
}

function PublishAnnouncementModal({
  open,
  role,
  sections,
  flash,
  onClose,
  onCreated,
}: {
  open: boolean
  role: string
  sections: { id: number; name: string; students: number }[]
  flash: ReturnType<typeof useFlash>
  onClose: () => void
  onCreated: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const fd = new FormData()
    fd.append('title', String(f.get('title')).trim())
    fd.append('body', String(f.get('body')).trim())
    fd.append('category', String(f.get('category') || 'general'))
    fd.append('priority', String(f.get('priority') || 'normal'))
    fd.append('audience', role === 'supervisor' ? 'students' : String(f.get('audience') || 'all'))
    const secId = String(f.get('section_id') ?? '')
    if (secId) fd.append('section_id', secId)
    if (file) fd.append('file', file)

    setBusy(true)
    try {
      await uploadWithProgress('/api/announcements', fd)
      flash.ok('Announcement published and recipients notified.')
      setFile(null)
      onCreated()
    } catch (er) {
      flash.fail(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Publish Announcement"
      description={
        role === 'supervisor'
          ? 'This announcement will appear automatically for your assigned students.'
          : 'Publish an announcement to students, supervisors, or a specific section.'
      }
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={submit} className="space-y-4 text-sm">
        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Title</span>
          <Input name="title" required minLength={3} placeholder="Announcement title" className="mt-1" />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Category</span>
            <select name="category" className={`${selectCls} mt-1 w-full`} defaultValue="academic">
              <option value="academic">Academic Updates</option>
              <option value="assignment">Assignments</option>
              <option value="weekly_submission">Weekly Submissions</option>
              <option value="meeting">Meetings</option>
              <option value="internship">Internship Updates</option>
              <option value="general">General Notices</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Priority</span>
            <select name="priority" className={`${selectCls} mt-1 w-full`} defaultValue="normal">
              <option value="normal">Normal Priority</option>
              <option value="important">Important / High Priority</option>
            </select>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {role === 'coordinator' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Audience</span>
              <select name="audience" className={`${selectCls} mt-1 w-full`} defaultValue="all">
                <option value="all">Everyone (Students &amp; Supervisors)</option>
                <option value="students">Students Only</option>
                <option value="supervisors">Supervisors Only</option>
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Target Section</span>
            <select name="section_id" className={`${selectCls} mt-1 w-full`} defaultValue="">
              <option value="">
                {role === 'supervisor' ? 'All My Assigned Students' : 'All Sections'}
              </option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.students} students)
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Message</span>
          <textarea
            name="body"
            required
            minLength={3}
            rows={4}
            maxLength={5000}
            className={areaCls}
            placeholder="Write the announcement details…"
          />
        </label>

        <FileUpload
          label="Optional Attachment (PDF, DOCX, ZIP, Image)"
          accept=".pdf,.doc,.docx,.zip,.pptx,.xlsx,.png,.jpg"
          allowedExtensions={['pdf', 'doc', 'docx', 'zip', 'pptx', 'xlsx', 'png', 'jpg']}
          maxSizeMB={10}
          file={file}
          onFileSelect={setFile}
        />

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Publishing…' : 'Publish Announcement'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
