import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Download,
  FileText,
  History,
  Trash2,
  Upload,
  UserCircle,
} from 'lucide-react'
import { ConfirmDialog } from '@/components/Dialog'
import { PHOTO_CHANGED_EVENT } from '@/components/Avatar'
import { FileUpload, type UploadStatus } from '@/components/FileUpload'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { ErrorBox, LoadingRows } from '@/components/States'
import { Flash, PageHeader, areaCls } from '@/components/common'
import { api, ApiError, downloadFile, tokenStore, uploadWithProgress } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'
import { useFlash } from '@/lib/useFlash'

interface CvDoc {
  id: number
  version: number
  original_name: string
  file_kind?: string
  size_bytes?: number
  is_current?: boolean
  uploaded_at: string
}

interface Profile {
  id: number
  name: string
  email: string
  personal_email: string | null
  reg_no: string
  department: string
  semester: number | null
  cgpa: number | null
  phone: string | null
  batch?: string | null
  section?: string | null
  has_photo?: boolean
  preferences: { domains: string[]; work_modes: string[]; locations: string[] }
  available_domains: string[]
  current_cv: CvDoc | null
  profile_confirmed: boolean
}

interface ExtractionPayload {
  summary?: string | null
  skills: { skill: string; evidence: string }[]
  languages?: string[]
  tools?: string[]
  education: string[]
  degree: string | null
  projects: string[]
  experience: string[]
  certifications: string[]
  achievements?: string[]
}

interface ConfirmedPayload {
  summary?: string | null
  skills: string[]
  languages?: string[]
  tools?: string[]
  education: string[]
  degree: string | null
  projects: string[]
  experience: string[]
  certifications: string[]
  achievements?: string[]
}

interface Extraction {
  cv: CvDoc
  extracted: ExtractionPayload | null
  confirmed: ConfirmedPayload | null
  confirmed_at: string | null
}

const MODES = [
  ['onsite', 'On-site'],
  ['remote', 'Virtual'],
  ['hybrid', 'Hybrid'],
] as const

const toLines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)

const toTags = (s: string) =>
  s
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean)

function MissingHint({ empty, label }: { empty: boolean; label: string }) {
  if (!empty) return null
  return (
    <span className="ml-2 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-normal text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
      <AlertCircle size={11} /> Not detected in CV — add {label} if applicable
    </span>
  )
}

export function ProfileCV() {
  const profile = useApi<Profile>('/api/student/profile')
  const flash = useFlash()

  if (profile.loading && !profile.data) return <LoadingRows rows={3} />
  if (profile.error || !profile.data) {
    return <ErrorBox message={profile.error ?? 'Profile unavailable'} onRetry={profile.reload} />
  }
  const p = profile.data

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<UserCircle className="text-primary dark:text-blue-400" size={22} />}
        title="Profile & CV Management"
        hint="Manage your profile photo, personal contact details, and reviewed CV information used for internship matching."
      />

      <Flash flash={flash} />

      <div className="grid gap-6 lg:grid-cols-3">
        <ProfilePhotoAndAcademicCard p={p} onChanged={profile.reload} flash={flash} />
        <div className="lg:col-span-2">
          <PersonalAndPreferencesForm
            p={p}
            onSaved={() => {
              flash.ok('Personal contact information and preferences saved.')
              profile.reload()
            }}
            onError={flash.fail}
          />
        </div>
      </div>

      <CvManagementPanel p={p} onChanged={profile.reload} flash={flash} />
    </div>
  )
}

function ProfilePhotoAndAcademicCard({
  p,
  onChanged,
  flash,
}: {
  p: Profile
  onChanged: () => void
  flash: ReturnType<typeof useFlash>
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [photoVer, setPhotoVer] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  useEffect(() => {
    if (!p.has_photo) {
      setPhotoUrl(null)
      return
    }
    let active = true
    let objectUrl: string | null = null
    const base = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
    const token = tokenStore.get()
    fetch(`${base}/api/students/${p.id}/photo?v=${photoVer}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => (res.ok ? res.blob() : Promise.reject()))
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setPhotoUrl(objectUrl)
      })
      .catch(() => {
        if (active) setPhotoUrl(null)
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [p.id, p.has_photo, photoVer])

  async function handlePhotoSelect(file: File | null) {
    if (!file) return
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      flash.fail(new Error('Unsupported image format. Allowed: PNG, JPG, JPEG, WEBP.'))
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      flash.fail(new Error('Profile image must be 2 MB or smaller.'))
      return
    }
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      await uploadWithProgress('/api/student/profile/photo', fd)
      flash.ok('Profile picture updated.')
      setPhotoVer((v) => v + 1)
      window.dispatchEvent(new Event(PHOTO_CHANGED_EVENT))
      onChanged()
    } catch (e) {
      flash.fail(e)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function removePhoto() {
    setUploading(true)
    try {
      await api('/api/student/profile/photo', { method: 'DELETE' })
      flash.ok('Profile picture removed.')
      setConfirmRemove(false)
      window.dispatchEvent(new Event(PHOTO_CHANGED_EVENT))
      onChanged()
    } catch (e) {
      flash.fail(e)
    } finally {
      setUploading(false)
    }
  }

  return (
    <Card className="space-y-5 p-5 text-sm">
      <div className="flex flex-col items-center text-center">
        <div className="relative h-24 w-24 overflow-hidden rounded-full border-2 border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
          {photoUrl ? (
            <img src={photoUrl} alt={p.name} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-slate-400">
              <UserCircle size={56} />
            </div>
          )}
        </div>
        <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">{p.name}</h2>
        <p className="text-xs font-mono text-slate-500">{p.reg_no}</p>

        <input
          ref={fileRef}
          type="file"
          accept=".png,.jpg,.jpeg,.webp"
          aria-label="Upload profile picture"
          className="sr-only"
          onChange={(e) => void handlePhotoSelect(e.target.files?.[0] ?? null)}
        />
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="gap-1.5 text-xs"
          >
            <Camera size={14} />
            {uploading ? 'Uploading…' : p.has_photo ? 'Replace Photo' : 'Upload Photo'}
          </Button>
          {p.has_photo && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              onClick={() => setConfirmRemove(true)}
              className="text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400"
            >
              Remove
            </Button>
          )}
        </div>
        <p className="mt-1 text-[11px] text-slate-400">PNG, JPG, WEBP · Max 2 MB</p>
      </div>

      <div className="space-y-2.5 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
        <h3 className="font-semibold uppercase tracking-wide text-slate-500">Academic Record (Institutional)</h3>
        <div className="flex justify-between">
          <span className="text-slate-500">University Email</span>
          <span className="font-medium text-slate-900 dark:text-slate-100">{p.email}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Department</span>
          <span className="font-medium text-slate-900 dark:text-slate-100">{p.department}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Semester / CGPA</span>
          <span className="font-medium text-slate-900 dark:text-slate-100">
            Sem {p.semester ?? '—'} · CGPA {p.cgpa ?? '—'}
          </span>
        </div>
        {(p.batch || p.section) && (
          <div className="flex justify-between">
            <span className="text-slate-500">Batch / Section</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {p.batch ?? '—'} {p.section ? `· ${p.section}` : ''}
            </span>
          </div>
        )}
        <p className="pt-1 text-[11px] text-slate-400">
          University email, registration number, department, semester, and CGPA are maintained by the university and cannot be overwritten here.
        </p>
      </div>

      <ConfirmDialog
        open={confirmRemove}
        title="Remove Profile Picture"
        message="Are you sure you want to remove your profile picture?"
        confirmLabel="Remove Photo"
        destructive
        busy={uploading}
        onConfirm={removePhoto}
        onCancel={() => setConfirmRemove(false)}
      />
    </Card>
  )
}

function PersonalAndPreferencesForm({
  p,
  onSaved,
  onError,
}: {
  p: Profile
  onSaved: () => void
  onError: (e: unknown) => void
}) {
  const [modes, setModes] = useState<string[]>(p.preferences.work_modes)
  const [domains, setDomains] = useState<string[]>(p.preferences.domains)
  const [busy, setBusy] = useState(false)
  const toggle = (list: string[], set: (v: string[]) => void, v: string) =>
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    try {
      await api('/api/student/profile', {
        method: 'PUT',
        body: JSON.stringify({
          phone: String(f.get('phone') ?? '').trim() || null,
          personal_email: String(f.get('personal_email') ?? '').trim() || null,
          domains,
          work_modes: modes,
          locations: String(f.get('locations') ?? '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      })
      onSaved()
    } catch (er) {
      onError(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-5">
      <h2 className="mb-1 text-base font-semibold text-slate-900 dark:text-slate-100">
        Personal Information &amp; Internship Preferences
      </h2>
      <p className="mb-4 text-xs text-slate-500">
        Update your personal contact details and preferred internship criteria.
      </p>
      <form onSubmit={submit} className="space-y-4 text-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Phone Number</span>
            <Input
              name="phone"
              pattern="[0-9+\-\s\(\)]*" maxLength={30} title="Use digits, spaces, +, - and brackets only." data-label="Phone number"
              defaultValue={p.phone ?? ''}
              placeholder="e.g. +92 300 1234567"
              className="mt-1"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Personal Email Address</span>
            <Input
              name="personal_email"
              type="email"
              defaultValue={p.personal_email ?? ''}
              placeholder="personal.name@example.com"
              className="mt-1"
            />
          </label>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            Preferred Internship Domains
          </legend>
          <div className="flex flex-wrap gap-2">
            {p.available_domains.map((d) => (
              <label
                key={d}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition ${
                  domains.includes(d)
                    ? 'border-primary bg-blue-50 font-medium text-primary dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={domains.includes(d)}
                  onChange={() => toggle(domains, setDomains, d)}
                  className="sr-only"
                />
                {d}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              Preferred Work Mode
            </legend>
            <div className="flex flex-wrap gap-2">
              {MODES.map(([v, l]) => (
                <label
                  key={v}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs transition ${
                    modes.includes(v)
                      ? 'border-primary bg-blue-50 font-medium text-primary dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={modes.includes(v)}
                    onChange={() => toggle(modes, setModes, v)}
                    className="sr-only"
                  />
                  {l}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Preferred Locations (comma separated)
            </span>
            <Input
              name="locations"
              defaultValue={p.preferences.locations.join(', ')}
              placeholder="Islamabad, Rawalpindi, Remote"
              className="mt-1"
            />
          </label>
        </div>

        <div className="pt-1">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? 'Saving…' : 'Save Personal Info & Preferences'}
          </Button>
        </div>
      </form>
    </Card>
  )
}

function CvManagementPanel({
  p,
  onChanged,
  flash,
}: {
  p: Profile
  onChanged: () => void
  flash: ReturnType<typeof useFlash>
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [status, setStatus] = useState<UploadStatus>('idle')
  const [progress, setProgress] = useState(0)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  const cvId = p.current_cv?.id ?? null
  const ext = useApi<Extraction>(cvId ? `/api/cv/${cvId}/extraction` : null)
  const history = useApi<{ items: CvDoc[] }>('/api/student/cv')

  async function upload(file: File) {
    const fd = new FormData()
    fd.append('file', file)
    setStatus('uploading')
    setProgress(0)
    setErrMsg(null)
    try {
      await uploadWithProgress('/api/student/cv', fd, (pct) => setProgress(pct))
      setStatus('success')
      setSelectedFile(null)
      flash.ok('CV uploaded and analysed. Please review and confirm the extracted details below.')
      onChanged()
      history.reload()
    } catch (e) {
      setStatus('error')
      setErrMsg(e instanceof ApiError ? e.message : 'CV upload failed.')
      flash.fail(e)
    }
  }

  async function handleDeleteCv() {
    if (!cvId) return
    setDeleting(true)
    try {
      await api(`/api/student/cv/${cvId}`, { method: 'DELETE' })
      flash.ok('CV deleted.')
      setConfirmDelete(false)
      onChanged()
      history.reload()
    } catch (e) {
      flash.fail(e)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <FileText size={18} className="text-primary dark:text-blue-400" />
            CV
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Upload or replace your CV. Supported formats: PDF, DOCX · Maximum file size: 5 MB · Text-based CVs only · Contact details are not extracted · Uploading a new CV preserves previous versions.
          </p>
        </div>
        {history.data && history.data.items.length > 1 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowHistory((v) => !v)}
            className="gap-1.5 text-xs"
          >
            <History size={14} /> Version History ({history.data.items.length})
          </Button>
        )}
      </div>

      {/* Current CV Summary Box */}
      {p.current_cv ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-sm dark:border-slate-800 dark:bg-slate-800/40">
          <div className="space-y-1">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              Current CV: <span className="font-bold text-primary dark:text-blue-400">{p.current_cv.original_name}</span>
            </p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
              <span>
                Version: <strong>{p.current_cv.version}</strong>
              </span>
              <span>·</span>
              <span>Uploaded: {fmtDateTime(p.current_cv.uploaded_at)}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                Status:{' '}
                {p.profile_confirmed ? (
                  <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <CheckCircle2 size={12} className="mr-1" /> Reviewed &amp; Confirmed
                  </Badge>
                ) : (
                  <Badge className="bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300">
                    <AlertCircle size={12} className="mr-1" /> Needs Your Review
                  </Badge>
                )}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadFile(
                  `/api/cv/${p.current_cv!.id}/download`,
                  `cv-v${p.current_cv!.version}-${p.current_cv!.original_name}`
                ).catch(flash.fail)
              }
              className="gap-1.5 text-xs"
            >
              <Download size={14} /> Download CV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              className="gap-1.5 text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400"
            >
              <Trash2 size={14} /> Delete CV
            </Button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500 dark:border-slate-700">
          No CV currently active. Upload your CV below to extract your skills and qualifications.
        </div>
      )}

      {/* Upload or Replace CV */}
      <div className="space-y-2">
        <FileUpload
          label={p.current_cv ? 'Replace CV (preserves previous versions)' : 'Upload CV'}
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
          successMessage="CV uploaded and analysed by server."
          onRetry={() => selectedFile && void upload(selectedFile)}
        />
        {selectedFile && status !== 'uploading' && (
          <Button size="sm" onClick={() => void upload(selectedFile)} className="gap-1.5">
            <Upload size={14} /> {p.current_cv ? 'Confirm & Replace CV' : 'Upload Selected CV'}
          </Button>
        )}
      </div>

      {/* Previous Versions Drawer */}
      {showHistory && history.data && (
        <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
          <p className="mb-2 font-semibold text-slate-700 dark:text-slate-300">Saved CV Versions</p>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {history.data.items.map((v) => (
              <li key={v.id} className="flex items-center justify-between py-1.5">
                <span>
                  <strong>v{v.version}</strong> — {v.original_name}{' '}
                  <span className="text-slate-400">({fmtDateTime(v.uploaded_at)})</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  onClick={() => downloadFile(`/api/cv/${v.id}/download`, `cv-v${v.version}`).catch(flash.fail)}
                >
                  Download
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Review Extracted Details */}
      {ext.loading && <LoadingRows rows={2} />}
      {ext.error && <ErrorBox message={ext.error} onRetry={ext.reload} />}
      {ext.data && cvId && (
        <ReviewExtractedForm
          key={`${cvId}-${ext.data.confirmed_at ?? 'unconfirmed'}`}
          cvId={cvId}
          profile={p}
          data={ext.data}
          onSaved={() => {
            flash.ok('Extracted CV details reviewed and confirmed.')
            ext.reload()
            onChanged()
          }}
          onError={flash.fail}
        />
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete Current CV"
        message={
          p.current_cv
            ? `Delete "${p.current_cv.original_name}" (Version ${p.current_cv.version})? If you have an earlier version, it will become your current CV.`
            : ''
        }
        confirmLabel="Delete CV"
        destructive
        busy={deleting}
        onConfirm={handleDeleteCv}
        onCancel={() => setConfirmDelete(false)}
      />
    </Card>
  )
}

function ReviewExtractedForm({
  cvId,
  profile,
  data,
  onSaved,
  onError,
}: {
  cvId: number
  profile: Profile
  data: Extraction
  onSaved: () => void
  onError: (e: unknown) => void
}) {
  const isConfirmed = data.confirmed !== null
  const rawExt = data.extracted
  const src: ConfirmedPayload | null =
    data.confirmed ??
    (rawExt
      ? {
          summary: rawExt.summary ?? null,
          skills: rawExt.skills.map((s) => s.skill),
          languages: rawExt.languages ?? [],
          tools: rawExt.tools ?? [],
          education: rawExt.education,
          degree: rawExt.degree,
          projects: rawExt.projects,
          experience: rawExt.experience,
          certifications: rawExt.certifications,
          achievements: rawExt.achievements ?? [],
        }
      : null)

  const [summary, setSummary] = useState(src?.summary ?? '')
  const [degree, setDegree] = useState(src?.degree ?? '')
  const [education, setEducation] = useState((src?.education ?? []).join('\n'))
  const [skills, setSkills] = useState((src?.skills ?? []).join(', '))
  const [languages, setLanguages] = useState((src?.languages ?? []).join(', '))
  const [tools, setTools] = useState((src?.tools ?? []).join(', '))
  const [projects, setProjects] = useState((src?.projects ?? []).join('\n'))
  const [experience, setExperience] = useState((src?.experience ?? []).join('\n'))
  const [certifications, setCertifications] = useState((src?.certifications ?? []).join('\n'))
  const [achievements, setAchievements] = useState((src?.achievements ?? []).join('\n'))
  const [busy, setBusy] = useState(false)

  if (!src) return null

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/api/student/cv/${cvId}/confirm`, {
        method: 'PUT',
        body: JSON.stringify({
          summary: summary.trim() || null,
          degree: degree.trim() || null,
          education: toLines(education),
          skills: toTags(skills),
          languages: toTags(languages),
          tools: toTags(tools),
          projects: toLines(projects),
          experience: toLines(experience),
          certifications: toLines(certifications),
          achievements: toLines(achievements),
        }),
      })
      onSaved()
    } catch (er) {
      onError(er)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 border-t border-slate-200 pt-5 text-sm dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Review Extracted Details
          </h3>
          <p className="text-xs text-slate-500">
            Information below was extracted directly from your uploaded CV. Review, edit or add missing details, then click Save Changes.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {isConfirmed ? (
            <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300">
              Student-Confirmed ({fmtDateTime(data.confirmed_at)})
            </Badge>
          ) : (
            <Badge className="bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300">
              Auto-Extracted · Unconfirmed
            </Badge>
          )}
        </div>
      </div>

      {/* 1. Personal Information (Privacy-Protected) */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
        <p className="font-semibold text-slate-700 dark:text-slate-200">
          1. Personal Information (Verified from Portal Profile — Contact details are never extracted from CVs)
        </p>
        <p className="mt-1 text-slate-600 dark:text-slate-400">
          Name: <strong>{profile.name}</strong> · Reg No: <strong>{profile.reg_no}</strong> · Department:{' '}
          <strong>{profile.department}</strong> · University Email: <strong>{profile.email}</strong>
        </p>
      </div>

      {/* 2. Professional Summary */}
      <label className="block">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          2. Professional Summary
          <MissingHint empty={!summary.trim()} label="summary" />
        </span>
        <textarea
          className={areaCls}
          rows={2}
          placeholder="Brief professional summary or objective from your CV"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
        />
      </label>

      {/* 3. Education & Degree */}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            3a. Detected Degree Program
            <MissingHint empty={!degree.trim()} label="degree" />
          </span>
          <Input
            value={degree}
            onChange={(e) => setDegree(e.target.value)}
            placeholder="e.g. BS Software Engineering"
            className="mt-1"
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            3b. Education Entries (one per line)
            <MissingHint empty={!education.trim()} label="education" />
          </span>
          <textarea
            className={areaCls}
            rows={2}
            value={education}
            onChange={(e) => setEducation(e.target.value)}
          />
        </label>
      </div>

      {/* 4, 5, 6. Technical Skills, Programming Languages, Tools & Technologies */}
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            4. All Technical Skills (comma separated)
            <MissingHint empty={!skills.trim()} label="skills" />
          </span>
          <textarea
            className={areaCls}
            rows={3}
            value={skills}
            onChange={(e) => setSkills(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            5. Programming Languages
            <MissingHint empty={!languages.trim()} label="languages" />
          </span>
          <textarea
            className={areaCls}
            rows={3}
            placeholder="e.g. Python, JavaScript, TypeScript, SQL"
            value={languages}
            onChange={(e) => setLanguages(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            6. Tools &amp; Technologies
            <MissingHint empty={!tools.trim()} label="tools" />
          </span>
          <textarea
            className={areaCls}
            rows={3}
            placeholder="e.g. React, FastAPI, Docker, Git"
            value={tools}
            onChange={(e) => setTools(e.target.value)}
          />
        </label>
      </div>

      {/* 7 & 8. Projects & Work Experience */}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            7. Projects (one per line)
            <MissingHint empty={!projects.trim()} label="projects" />
          </span>
          <textarea
            className={areaCls}
            rows={3}
            value={projects}
            onChange={(e) => setProjects(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            8. Work Experience (one per line)
            <MissingHint empty={!experience.trim()} label="experience" />
          </span>
          <textarea
            className={areaCls}
            rows={3}
            value={experience}
            onChange={(e) => setExperience(e.target.value)}
          />
        </label>
      </div>

      {/* 9 & 10. Certifications & Achievements */}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            9. Certifications (one per line)
            <MissingHint empty={!certifications.trim()} label="certifications" />
          </span>
          <textarea
            className={areaCls}
            rows={2}
            value={certifications}
            onChange={(e) => setCertifications(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            10. Achievements &amp; Honors (one per line)
            <MissingHint empty={!achievements.trim()} label="achievements" />
          </span>
          <textarea
            className={areaCls}
            rows={2}
            value={achievements}
            onChange={(e) => setAchievements(e.target.value)}
          />
        </label>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <span className="text-xs text-slate-500">
          Saving confirms these details as your authoritative profile for AI internship matching.
        </span>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save Changes'}
        </Button>
      </div>
    </form>
  )
}
