import { useRef, useState, type FormEvent } from 'react'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Card, Input } from '@/components/ui/primitives'
import { Flash, PageHeader, selectCls } from '@/components/common'
import { ApiError, uploadWithProgress } from '@/lib/api'
import { useFlash } from '@/lib/useFlash'

export function SelfFound() {
  const flash = useFlash()
  const formRef = useRef<HTMLFormElement>(null)
  const [letter, setLetter] = useState<File | null>(null)
  const [status, setStatus] = useState<UploadStatus>('idle')
  const [progress, setProgress] = useState(0)
  const [errMsg, setErrMsg] = useState<string | null>(null)

  async function doSubmit() {
    const form = formRef.current
    if (!form) return
    if (!letter) {
      setStatus('error')
      setErrMsg('Please choose your offer letter file before submitting.')
      return
    }
    const fd = new FormData(form)
    const sd = String(fd.get('start_date') || ''), ed = String(fd.get('end_date') || '')
    if (sd && ed) {
      const days = Math.round((Date.parse(ed) - Date.parse(sd)) / 86400000) + 1
      if (days < 1) { setStatus('error'); setErrMsg('End date cannot be before the start date.'); return }
      if (days < 42 || days > 56) { setStatus('error'); setErrMsg(`The internship must last 6 to 8 weeks; these dates cover ${Math.floor(days / 7)} week(s) and ${days % 7} day(s).`); return }
    }
    fd.set('letter', letter)
    for (const k of ['start_date', 'end_date']) if (!fd.get(k)) fd.delete(k)
    setStatus('uploading')
    setProgress(0)
    setErrMsg(null)
    try {
      await uploadWithProgress('/api/student/self-found', fd, (pct) => setProgress(pct))
      setStatus('success')
      flash.ok('Submitted. Go to Applications & Offers to accept the offer; your assigned supervisor will then verify it.')
      form.reset()
      setLetter(null)
    } catch (er) {
      setStatus('error')
      setErrMsg(er instanceof ApiError ? er.message : 'Submission failed.')
      flash.fail(er)
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    void doSubmit()
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={<Upload className="text-primary dark:text-blue-400" size={24} />} title="Self-Found Internship" hint="Found an internship yourself? Submit the details and your offer letter for verification." />
      <Flash flash={flash} />
      <Card className="p-5">
        <form ref={formRef} onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
          <label>Organisation *<Input name="organisation_name" required minLength={2} className="mt-1" /></label>
          <label>Role / title *<Input name="role_title" required minLength={2} className="mt-1" /></label>
          <label>Work mode<select name="work_mode" className={`${selectCls} mt-1 w-full`}><option value="unknown">Not stated</option><option value="onsite">On-site</option><option value="remote">Virtual</option><option value="hybrid">Hybrid</option></select></label>
          <span />
          <label>Start date<Input name="start_date" type="date" className="mt-1" /></label>
          <label>End date<Input name="end_date" type="date" className="mt-1" /></label>
          <div className="sm:col-span-2">
            <FileUpload
              label="Offer letter or supporting document *"
              ariaLabel="Offer letter file"
              accept=".pdf,.docx,.png,.jpg,.jpeg"
              allowedExtensions={['pdf', 'docx', 'png', 'jpg', 'jpeg']}
              maxSizeMB={5}
              file={letter}
              onFileSelect={(f) => {
                setLetter(f)
                setStatus('idle')
                setProgress(0)
                setErrMsg(null)
              }}
              status={status}
              progress={progress}
              errorMessage={errMsg}
              successMessage="Offer letter uploaded and verified."
              onRetry={() => void doSubmit()}
            />
          </div>
          <p className="text-xs text-slate-500 sm:col-span-2">Uploading a letter does not make you placed. You must accept the offer, and your assigned supervisor must verify it.</p>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={status === 'uploading' || !letter}>
              {status === 'uploading' ? 'Uploading…' : 'Submit for verification'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
