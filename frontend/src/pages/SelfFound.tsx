import { useState, type FormEvent } from 'react'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, Input } from '@/components/ui/primitives'
import { Flash, PageHeader, selectCls } from '@/components/common'
import { api } from '@/lib/api'
import { useFlash } from '@/lib/useFlash'

export function SelfFound() {
  const flash = useFlash()
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    for (const k of ['start_date', 'end_date']) if (!fd.get(k)) fd.delete(k)
    setBusy(true)
    try {
      await api('/api/student/self-found', { method: 'POST', body: fd })
      flash.ok('Submitted. Go to My Applications to accept the offer; the Coordinator will then verify it.')
      form.reset()
    } catch (er) { flash.fail(er) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <PageHeader icon={<Upload className="text-primary dark:text-blue-400" size={24} />} title="Self-Found Internship" hint="Found an internship yourself? Submit the details and your offer letter for verification." />
      <Flash flash={flash} />
      <Card className="p-5">
        <form onSubmit={submit} className="grid gap-3 text-sm sm:grid-cols-2">
          <label>Organisation *<Input name="organisation_name" required minLength={2} className="mt-1" /></label>
          <label>Role / title *<Input name="role_title" required minLength={2} className="mt-1" /></label>
          <label>Work mode<select name="work_mode" className={`${selectCls} mt-1 w-full`}><option value="unknown">Not stated</option><option value="onsite">On-site</option><option value="remote">Virtual</option><option value="hybrid">Hybrid</option></select></label>
          <span />
          <label>Start date<Input name="start_date" type="date" className="mt-1" /></label>
          <label>End date<Input name="end_date" type="date" className="mt-1" /></label>
          <label className="sm:col-span-2">Offer letter or supporting document * (PDF, DOCX, PNG, JPG, up to 5 MB)<input name="letter" type="file" required accept=".pdf,.docx,.png,.jpg,.jpeg" className="mt-1 block text-sm" /></label>
          <p className="text-xs text-slate-500 sm:col-span-2">Uploading a letter does not make you placed. You must accept the offer, and the Coordinator must verify it.</p>
          <div className="sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? 'Uploading…' : 'Submit for verification'}</Button></div>
        </form>
      </Card>
    </div>
  )
}
