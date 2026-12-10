import { useState } from 'react'
import {
  Calendar,
  Download,
  FileText,
  History,
  Lock,
  Upload,
} from 'lucide-react'
import { ConfirmDialog } from '@/components/Dialog'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, Pill, areaCls } from '@/components/common'
import { api, ApiError, downloadFile, uploadWithProgress } from '@/lib/api'
import { fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'
import { initialParam } from '@/lib/query'

interface TaskSub {
  id: number
  version: number
  is_current: boolean
  original_name: string
  file_kind: string
  size_bytes: number
  comment: string | null
  status: string
  feedback: string | null
  reviewed_at: string | null
  submitted_at: string
}

interface StudentTask {
  id: number
  supervisor_name: string
  section_name: string
  title: string
  description: string | null
  category: string
  allowed_types: string[]
  max_mb: number
  due_at: string
  effective_due_at: string
  status: string
  is_past_due: boolean
  can_submit: boolean
  closed_reason: string | null
  has_attachment: boolean
  attachment_name: string | null
  current_submission: TaskSub | null
  history: TaskSub[]
}

interface StandardLogsData {
  open: boolean
  logs: { week_no: number; summary: string | null; hours: number | null; status: string; feedback: string | null }[]
  reports: { cycle_no: number; due_after_week: number; content: string | null; status: string; feedback: string | null }[]
}

export function StudentLogs() {
  const [tab, setTab] = useState<'tasks' | 'weekly'>(() => initialParam('tab', 'tasks', ['tasks', 'weekly'] as const))
  const tasks = useApi<{ supervisor_assigned: boolean; supervisor_name?: string; items: StudentTask[] }>(
    '/api/student/tasks'
  )
  const std = useApi<StandardLogsData>('/api/student/logs')
  const flash = useFlash()

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<FileText className="text-primary dark:text-blue-400" size={22} />}
        title="Weekly Logs & Progress Reports"
        hint="Complete submission tasks assigned by your supervisor and record your weekly internship logs."
      />

      <Flash flash={flash} />

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <Button size="sm" variant={tab === 'tasks' ? 'default' : 'outline'} onClick={() => setTab('tasks')}>
          Supervisor Submission Tasks ({tasks.data?.items.length ?? 0})
        </Button>
        <Button size="sm" variant={tab === 'weekly' ? 'default' : 'outline'} onClick={() => setTab('weekly')}>
          Standard Weekly Logs &amp; Cycles
        </Button>
      </div>

      {tab === 'tasks' && (
        <div className="space-y-4">
          {tasks.loading && <LoadingRows rows={2} />}
          {tasks.error && <ErrorBox message={tasks.error} onRetry={tasks.reload} />}
          {!tasks.loading && !tasks.error && tasks.data && !tasks.data.supervisor_assigned && (
            <EmptyState
              title="No supervisor assigned yet"
              hint="Once the Coordinator assigns your faculty supervisor, their submission tasks for your section will appear here automatically."
            />
          )}
          {!tasks.loading &&
            !tasks.error &&
            tasks.data &&
            tasks.data.supervisor_assigned &&
            tasks.data.items.length === 0 && (
              <EmptyState
                title="No submission tasks posted yet"
                hint={`Your supervisor (${tasks.data.supervisor_name ?? 'Faculty Supervisor'}) has not posted any submission tasks for your section yet.`}
              />
            )}
          {tasks.data?.items.map((t) => (
            <StudentTaskCard key={t.id} task={t} flash={flash} onSubmitted={tasks.reload} />
          ))}
        </div>
      )}

      {tab === 'weekly' && (
        <div className="space-y-6">
          {std.loading && !std.data && <LoadingRows rows={2} />}
          {std.error && <ErrorBox message={std.error} onRetry={std.reload} />}
          {std.data && (
            <>
              {!std.data.open && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/50 dark:text-amber-300">
                  Standard weekly log entries open after your assigned supervisor verifies your placement.
                </div>
              )}
              <section className="space-y-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Weekly Activity Logs</h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {std.data.logs.map((l) => (
                    <StandardEntryCard
                      key={`l${l.week_no}`}
                      kind="logs"
                      no={l.week_no}
                      text={l.summary}
                      hours={l.hours}
                      status={l.status}
                      feedback={l.feedback}
                      open={std.data!.open}
                      flash={flash}
                      onSaved={std.reload}
                    />
                  ))}
                </div>
              </section>

              <section className="space-y-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Fortnightly Progress Reports
                </h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {std.data.reports.map((r) => (
                    <StandardEntryCard
                      key={`r${r.cycle_no}`}
                      kind="reports"
                      no={r.cycle_no}
                      text={r.content}
                      status={r.status}
                      feedback={r.feedback}
                      open={std.data!.open}
                      flash={flash}
                      onSaved={std.reload}
                    />
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function StudentTaskCard({
  task,
  flash,
  onSubmitted,
}: {
  task: StudentTask
  flash: ReturnType<typeof useFlash>
  onSubmitted: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [comment, setComment] = useState('')
  const [status, setStatus] = useState<UploadStatus>('idle')
  const [progress, setProgress] = useState(0)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)

  const cur = task.current_submission
  const displayStatus = cur
    ? cur.status
    : task.can_submit
      ? 'pending'
      : 'not_submitted'

  async function handleUpload() {
    if (!file) return
    setStatus('uploading')
    setProgress(0)
    setErrMsg(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      if (comment.trim()) fd.append('comment', comment.trim())
      await uploadWithProgress(`/api/student/tasks/${task.id}/submit`, fd, (pct) => setProgress(pct))
      setStatus('success')
      setFile(null)
      setComment('')
      flash.ok(`Submitted file for "${task.title}".`)
      onSubmitted()
    } catch (e) {
      setStatus('error')
      setErrMsg(e instanceof ApiError ? e.message : 'Submission upload failed.')
      flash.fail(e)
    }
  }

  return (
    <Card className="space-y-4 p-5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{task.title}</h3>
            <Badge className="capitalize">{label(task.category)}</Badge>
            <Pill value={displayStatus} />
          </div>
          <p className="text-xs text-slate-500">
            Supervisor: <strong>{task.supervisor_name}</strong> · Section: <strong>{task.section_name}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
            <Calendar size={13} className="text-slate-400" />
            Due: <strong>{fmtDateTime(task.effective_due_at)}</strong>
          </span>
          {task.has_attachment && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadFile(
                  `/api/tasks/${task.id}/attachment`,
                  task.attachment_name ?? `task-${task.id}-reference`
                ).catch(flash.fail)
              }
              className="h-7 gap-1 px-2.5 text-xs"
            >
              <Download size={12} /> Reference File
            </Button>
          )}
        </div>
      </div>

      {task.description && (
        <p className="whitespace-pre-line rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
          {task.description}
        </p>
      )}

      {/* Current Submission Info */}
      {cur && (
        <div className="rounded-lg border border-slate-200 p-3.5 text-xs dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Your Submission (v{cur.version}): {cur.original_name}
              </span>
              <span className="ml-2 text-slate-500">· Submitted {fmtDateTime(cur.submitted_at)}</span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() =>
                  downloadFile(`/api/tasks/submissions/${cur.id}/file`, cur.original_name).catch(flash.fail)
                }
              >
                <Download size={12} /> Download
              </Button>
              {task.history.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={() => setShowHistory((v) => !v)}
                >
                  <History size={12} /> History ({task.history.length})
                </Button>
              )}
            </div>
          </div>
          {cur.feedback && (
            <div className="mt-2 rounded bg-amber-50 p-2 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
              <strong>Supervisor Feedback:</strong> {cur.feedback}
            </div>
          )}
        </div>
      )}

      {/* Version History */}
      {showHistory && task.history.length > 1 && (
        <div className="rounded-lg border border-slate-100 bg-slate-50/50 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/30">
          <p className="mb-1.5 font-semibold text-slate-600 dark:text-slate-300">Submission History</p>
          <ul className="divide-y divide-slate-200/70 dark:divide-slate-800">
            {task.history.map((h) => (
              <li key={h.id} className="flex items-center justify-between py-1.5">
                <span>
                  <strong>v{h.version}</strong> — {h.original_name} ({fmtDateTime(h.submitted_at)}) ·{' '}
                  <span className="capitalize">{label(h.status)}</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(`/api/tasks/submissions/${h.id}/file`, h.original_name).catch(flash.fail)
                  }
                  className="font-medium text-primary hover:underline dark:text-blue-400"
                >
                  Download
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Upload / Resubmit Form */}
      {task.can_submit ? (
        <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <FileUpload
            label={cur ? 'Upload New Version' : 'Upload Submission File'}
            accept={task.allowed_types.map((e) => `.${e}`).join(',')}
            allowedExtensions={task.allowed_types}
            maxSizeMB={task.max_mb}
            file={file}
            onFileSelect={(f) => {
              setFile(f)
              setStatus('idle')
              setProgress(0)
              setErrMsg(null)
            }}
            status={status}
            progress={progress}
            errorMessage={errMsg}
            successMessage="Submission confirmed by server."
            onRetry={() => file && void handleUpload()}
          />
          {file && status !== 'uploading' && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Optional note or comment for your supervisor"
                className="flex-1 text-xs"
              />
              <Button size="sm" onClick={() => void handleUpload()} className="gap-1.5 shrink-0">
                <Upload size={14} /> {cur ? 'Submit New Version' : 'Submit File'}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-400">
          <Lock size={14} />
          <span>
            Submissions are closed ({task.closed_reason ?? 'Deadline passed'}). Contact your supervisor if you need an extension.
          </span>
        </div>
      )}
    </Card>
  )
}

function StandardEntryCard({
  kind,
  no,
  text,
  hours,
  status,
  feedback,
  open,
  flash,
  onSaved,
}: {
  kind: 'logs' | 'reports'
  no: number
  text: string | null
  hours?: number | null
  status: string
  feedback: string | null
  open: boolean
  flash: ReturnType<typeof useFlash>
  onSaved: () => void
}) {
  const locked = status === 'submitted' || status === 'reviewed' || !open
  const [summary, setSummary] = useState(text ?? '')
  const [h, setH] = useState(hours ?? 0)
  const [busy, setBusy] = useState(false)
  const [confirmSubmit, setConfirmSubmit] = useState(false)

  async function save(submit: boolean) {
    setBusy(true)
    try {
      await api(`/api/student/${kind}/${no}`, {
        method: 'PUT',
        body: JSON.stringify({ summary, hours: kind === 'logs' ? h : null, submit }),
      })
      flash.ok(submit ? 'Submitted for supervisor review.' : 'Draft saved.')
      setConfirmSubmit(false)
      onSaved()
    } catch (e) {
      flash.fail(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-3 p-4 text-sm">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-900 dark:text-slate-100">
          {kind === 'logs' ? `Week ${no}` : `Progress Report ${no}`}
        </h3>
        <Pill value={status === 'not_started' ? 'open' : status} />
      </div>
      <textarea
        aria-label={`${kind} ${no} text`}
        className={areaCls}
        rows={3}
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        disabled={locked}
        maxLength={5000}
        placeholder="Describe what you did, learned and any challenges (at least 10 characters)."
      />
      {kind === 'logs' && (
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
          Hours worked
          <Input
            type="number"
            min={0}
            max={80}
            value={h}
            onChange={(e) => setH(Number(e.target.value))}
            disabled={locked}
            className="mt-1 max-w-[120px]"
          />
        </label>
      )}
      {feedback && (
        <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          <strong>Feedback:</strong> {feedback}
        </p>
      )}
      {!locked && (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || summary.trim().length < 10}
            onClick={() => void save(false)}
          >
            Save Draft
          </Button>
          <Button
            size="sm"
            disabled={busy || summary.trim().length < 10}
            onClick={() => setConfirmSubmit(true)}
          >
            Submit
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmSubmit}
        title={`Submit ${kind === 'logs' ? `Week ${no} Log` : `Progress Report ${no}`}`}
        message="Submit this entry for supervisor review? Once submitted, it cannot be edited unless returned by your supervisor."
        confirmLabel="Submit for Review"
        busy={busy}
        onConfirm={() => void save(true)}
        onCancel={() => setConfirmSubmit(false)}
      />
    </Card>
  )
}
