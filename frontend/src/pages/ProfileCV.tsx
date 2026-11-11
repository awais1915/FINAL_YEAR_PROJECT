import { useState, type FormEvent } from 'react'
import { CheckCircle2, FileText, UserCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { api, ApiError, uploadWithProgress } from '@/lib/api'
import { useApi } from '@/lib/useApi'

interface Profile {
  name: string; email: string; reg_no: string; department: string; semester: number | null; cgpa: number | null
  phone: string | null; preferences: { domains: string[]; work_modes: string[]; locations: string[] }
  available_domains: string[]; current_cv: { id: number; version: number; original_name: string; uploaded_at: string } | null
  profile_confirmed: boolean
}
interface Extraction {
  extracted: { skills: { skill: string; evidence: string }[]; education: string[]; degree: string | null; projects: string[]; experience: string[]; certifications: string[] } | null
  confirmed: { skills: string[]; education: string[]; degree: string | null; projects: string[]; experience: string[]; certifications: string[] } | null
}
const MODES = [['onsite', 'On-site'], ['remote', 'Virtual'], ['hybrid', 'Hybrid']] as const
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean)

export function ProfileCV() {
  const profile = useApi<Profile>('/api/student/profile')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const say = (ok: boolean, text: string) => setMsg({ ok, text })
  const err = (e: unknown) => say(false, e instanceof ApiError ? e.message : 'Something went wrong. Please try again.')

  if (profile.loading && !profile.data) return <LoadingRows rows={2} />
  if (profile.error || !profile.data) return <ErrorBox message={profile.error ?? 'Profile unavailable'} onRetry={profile.reload} />
  const p = profile.data

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-slate-100"><UserCircle className="text-primary dark:text-blue-400" size={24} /> Profile &amp; CV</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Your reviewed CV information is what the system uses to match you with internships.</p>
      </div>
      {msg && <p role="status" className={`rounded-md px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'}`}>{msg.text}</p>}

      <Card className="grid gap-3 p-5 text-sm sm:grid-cols-2">
        <div><span className="text-slate-500">Name</span><p className="font-medium">{p.name}</p></div>
        <div><span className="text-slate-500">Registration no.</span><p className="font-medium">{p.reg_no}</p></div>
        <div><span className="text-slate-500">Department</span><p className="font-medium">{p.department}</p></div>
        <div><span className="text-slate-500">Semester / CGPA</span><p className="font-medium">{p.semester ?? 'Not recorded'} / {p.cgpa ?? 'Not recorded'}</p></div>
        <p className="text-xs text-slate-500 sm:col-span-2">Name, registration number, semester and CGPA come from university records and cannot be edited here.</p>
      </Card>

      <PreferencesForm p={p} onSaved={() => { say(true, 'Preferences saved.'); profile.reload() }} onError={err} />
      <CvPanel p={p} onChanged={profile.reload} say={say} onError={err} />
    </div>
  )
}

function PreferencesForm({ p, onSaved, onError }: { p: Profile; onSaved: () => void; onError: (e: unknown) => void }) {
  const [modes, setModes] = useState<string[]>(p.preferences.work_modes)
  const [domains, setDomains] = useState<string[]>(p.preferences.domains)
  const [busy, setBusy] = useState(false)
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    try {
      await api('/api/student/profile', { method: 'PUT', body: JSON.stringify({
        phone: String(f.get('phone') ?? '').trim() || null, domains, work_modes: modes,
        locations: String(f.get('locations') ?? '').split(',').map((s) => s.trim()).filter(Boolean) }) })
      onSaved()
    } catch (er) { onError(er) } finally { setBusy(false) }
  }
  return (
    <Card className="p-5">
      <h2 className="mb-3 font-semibold">Contact &amp; internship preferences</h2>
      <form onSubmit={submit} className="space-y-4 text-sm">
        <label className="block">Phone<Input name="phone" defaultValue={p.phone ?? ''} className="mt-1 max-w-xs" /></label>
        <fieldset><legend className="mb-1">Preferred domains</legend>
          <div className="flex flex-wrap gap-2">{p.available_domains.map((d) => (
            <label key={d} className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1 dark:border-slate-700"><input type="checkbox" checked={domains.includes(d)} onChange={() => toggle(domains, setDomains, d)} />{d}</label>))}</div></fieldset>
        <fieldset><legend className="mb-1">Preferred work mode</legend>
          <div className="flex flex-wrap gap-2">{MODES.map(([v, l]) => (
            <label key={v} className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1 dark:border-slate-700"><input type="checkbox" checked={modes.includes(v)} onChange={() => toggle(modes, setModes, v)} />{l}</label>))}</div></fieldset>
        <label className="block">Preferred locations (comma separated)<Input name="locations" defaultValue={p.preferences.locations.join(', ')} className="mt-1" /></label>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</Button>
      </form>
    </Card>
  )
}

function CvPanel({ p, onChanged, say, onError }: { p: Profile; onChanged: () => void; say: (ok: boolean, t: string) => void; onError: (e: unknown) => void }) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [status, setStatus] = useState<UploadStatus>('idle')
  const [progress, setProgress] = useState(0)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const cvId = p.current_cv?.id ?? null
  const ext = useApi<Extraction>(cvId ? `/api/cv/${cvId}/extraction` : null)

  async function upload(file: File) {
    const fd = new FormData()
    fd.append('file', file)
    setStatus('uploading')
    setProgress(0)
    setErrMsg(null)
    try {
      await uploadWithProgress('/api/student/cv', fd, (pct) => setProgress(pct))
      setStatus('success')
      say(true, 'CV uploaded. Please review the extracted details below.')
      onChanged()
    } catch (e) {
      setStatus('error')
      setErrMsg(e instanceof ApiError ? e.message : 'CV upload failed.')
      onError(e)
    }
  }
  async function download() {
    try {
      const token = sessionStorage.getItem('ips_token')
      const base = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
      const res = await fetch(`${base}/api/cv/${cvId}/download`, { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) throw new ApiError(res.status, 'Download failed')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a'); a.href = url; a.download = `cv-v${p.current_cv?.version}`; a.click(); URL.revokeObjectURL(url)
    } catch (e) { onError(e) }
  }

  return (
    <Card className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><FileText size={16} /> CV</h2>
      <FileUpload
        label="Upload or replace your CV"
        ariaLabel="Upload CV (PDF or DOCX)"
        accept=".pdf,.docx"
        allowedExtensions={['pdf', 'docx']}
        maxSizeMB={5}
        file={selectedFile}
        onFileSelect={(f) => {
          setSelectedFile(f)
          setStatus('idle')
          setProgress(0)
          setErrMsg(null)
        }}
        status={status}
        progress={progress}
        errorMessage={errMsg}
        successMessage="CV uploaded and parsed on server."
        onRetry={() => selectedFile && void upload(selectedFile)}
      />
      {selectedFile && status !== 'uploading' && (
        <div>
          <Button size="sm" onClick={() => void upload(selectedFile)}>
            Upload Selected CV
          </Button>
        </div>
      )}
      <p className="text-xs text-slate-500 dark:text-slate-400">Text-based CVs only. Uploading a new file keeps the old version in your history. Contact details are not extracted.</p>
      {!p.current_cv && <p className="text-sm text-slate-600 dark:text-slate-400">No CV uploaded yet.</p>}
      {p.current_cv && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>Current: <strong>{p.current_cv.original_name}</strong> (version {p.current_cv.version})</span>
          {p.profile_confirmed ? <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"><CheckCircle2 size={12} className="mr-1" />Reviewed</Badge> : <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">Needs your review</Badge>}
          <Button variant="outline" size="sm" onClick={download}>Download</Button>
        </div>
      )}
      {ext.loading && <LoadingRows rows={1} />}
      {ext.error && <ErrorBox message={ext.error} onRetry={ext.reload} />}
      {ext.data && cvId && <ReviewForm key={cvId} cvId={cvId} data={ext.data} onSaved={() => { say(true, 'Your profile details are confirmed.'); ext.reload(); onChanged() }} onError={onError} />}
    </Card>
  )
}

function ReviewForm({ cvId, data, onSaved, onError }: { cvId: number; data: Extraction; onSaved: () => void; onError: (e: unknown) => void }) {
  const src = data.confirmed ?? (data.extracted ? { skills: data.extracted.skills.map((s) => s.skill), education: data.extracted.education, degree: data.extracted.degree, projects: data.extracted.projects, experience: data.extracted.experience, certifications: data.extracted.certifications } : null)
  const [skills, setSkills] = useState(() => src?.skills.join(', ') ?? '')
  const [busy, setBusy] = useState(false)
  if (!src) return null

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const g = (k: string) => String(f.get(k) ?? '')
    setBusy(true)
    try {
      await api(`/api/student/cv/${cvId}/confirm`, { method: 'PUT', body: JSON.stringify({
        skills: skills.split(/[,;]/).map((s) => s.trim()).filter(Boolean), degree: g('degree').trim() || null,
        education: lines(g('education')), projects: lines(g('projects')), experience: lines(g('experience')), certifications: lines(g('certifications')) }) })
      onSaved()
    } catch (er) { onError(er) } finally { setBusy(false) }
  }
  const area = 'mt-1 w-full rounded-md border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800'
  return (
    <form onSubmit={submit} className="space-y-3 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
      <h3 className="font-semibold">Review extracted details</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400">The system found these items automatically. Empty means nothing was found, not that you lack it. Correct anything wrong and add what is missing, then confirm.</p>
      <label className="block">Skills (comma separated)<textarea className={area} rows={2} value={skills} onChange={(e) => setSkills(e.target.value)} /></label>
      <label className="block">Degree<Input name="degree" defaultValue={src.degree ?? ''} className="mt-1" /></label>
      <label className="block">Education (one per line)<textarea name="education" className={area} rows={3} defaultValue={src.education.join('\n')} /></label>
      <label className="block">Projects (one per line)<textarea name="projects" className={area} rows={4} defaultValue={src.projects.join('\n')} /></label>
      <label className="block">Experience (one per line)<textarea name="experience" className={area} rows={3} defaultValue={src.experience.join('\n')} /></label>
      <label className="block">Certifications (one per line)<textarea name="certifications" className={area} rows={3} defaultValue={src.certifications.join('\n')} /></label>
      <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Confirm my details'}</Button>
    </form>
  )
}
