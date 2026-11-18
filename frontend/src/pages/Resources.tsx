import { useRef, useState, type FormEvent } from 'react'
import { BookOpen } from 'lucide-react'
import { ConfirmDialog } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, selectCls } from '@/components/common'
import { api, ApiError, downloadFile, uploadWithProgress } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fmtDate } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface Res { id: number; title: string; description: string | null; category: string; audience: string; file_kind: string; created_at: string }

export function Resources() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<{ items: Res[] }>('/api/resources')
  const flash = useFlash()
  const formRef = useRef<HTMLFormElement>(null)
  const [resFile, setResFile] = useState<File | null>(null)
  const [status, setStatus] = useState<UploadStatus>('idle')
  const [progress, setProgress] = useState(0)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const isCoord = user?.role === 'coordinator'

  async function doUpload() {
    const form = formRef.current
    if (!form || !resFile) return
    const fd = new FormData(form)
    fd.set('file', resFile)
    setStatus('uploading')
    setProgress(0)
    setErrMsg(null)
    try {
      await uploadWithProgress('/api/coordinator/resources', fd, (pct) => setProgress(pct))
      setStatus('success')
      flash.ok('Resource uploaded.')
      form.reset()
      setResFile(null)
      reload()
    } catch (er) {
      setStatus('error')
      setErrMsg(er instanceof ApiError ? er.message : 'Resource upload failed.')
      flash.fail(er)
    }
  }

  function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    void doUpload()
  }

  async function confirmRemove() {
    if (deleteId === null) return
    try {
      await api(`/api/coordinator/resources/${deleteId}`, { method: 'DELETE' })
      flash.ok('Resource deleted.')
      setDeleteId(null)
      reload()
    } catch (er) {
      flash.fail(er)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={<BookOpen className="text-primary dark:text-blue-400" size={24} />} title={isCoord ? 'Documents & Resources' : 'Learning Resources'} hint="Templates, policies and guides shared by the Internship Coordinator." />
      <Flash flash={flash} />
      {isCoord && (
        <Card className="p-5">
          <form ref={formRef} onSubmit={upload} className="grid gap-3 text-sm sm:grid-cols-2">
            <label>Title *<Input name="title" required minLength={3} className="mt-1" /></label>
            <label>Category<select name="category" className={`${selectCls} mt-1 w-full`}><option value="template">Template</option><option value="policy">Policy</option><option value="guide">Guide</option><option value="general">General</option></select></label>
            <label>Audience<select name="audience" className={`${selectCls} mt-1 w-full`}><option value="all">Everyone</option><option value="students">Students</option><option value="supervisors">Supervisors</option></select></label>
            <label>Description<Input name="description" maxLength={500} className="mt-1" /></label>
            <div className="sm:col-span-2">
              <FileUpload
                label="Resource document *"
                ariaLabel="Resource document file"
                accept=".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg"
                allowedExtensions={['pdf', 'docx', 'xlsx', 'pptx', 'png', 'jpg', 'jpeg']}
                maxSizeMB={10}
                file={resFile}
                onFileSelect={(f) => {
                  setResFile(f)
                  setStatus('idle')
                  setProgress(0)
                  setErrMsg(null)
                }}
                status={status}
                progress={progress}
                errorMessage={errMsg}
                successMessage="Document uploaded and saved."
                onRetry={() => void doUpload()}
              />
            </div>
            <div className="sm:col-span-2"><Button type="submit" disabled={status === 'uploading' || !resFile}>{status === 'uploading' ? 'Uploading…' : 'Upload'}</Button></div>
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
              {isCoord && <Button size="sm" variant="outline" onClick={() => setDeleteId(r.id)}>Delete</Button>}</div>
          </Card>
        ))}
      </div>
      <ConfirmDialog
        open={deleteId !== null}
        title="Delete Resource"
        message="Are you sure you want to delete this resource document?"
        confirmLabel="Delete Resource"
        destructive
        onConfirm={confirmRemove}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  )
}
