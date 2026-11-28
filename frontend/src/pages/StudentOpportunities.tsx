import { useState } from 'react'
import {
  Briefcase,
  Building2,
  Calendar,
  Clock,
  ExternalLink,
  MapPin,
  Search,
} from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Badge, Card, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { PageHeader, Pill, selectCls } from '@/components/common'
import { useApi } from '@/lib/useApi'
import { MODE_LABEL, type Opportunity, type Page } from '@/lib/opportunities'

function resolveOrgLogoUrl(org: Opportunity['organisation']): string | null {
  if (org.logo_url && org.logo_url.trim()) return org.logo_url.trim()
  if (org.website_url && org.website_url.trim()) {
    try {
      const u = new URL(org.website_url.trim())
      if (u.hostname && !u.hostname.endsWith('.example') && !u.hostname.endsWith('.local') && !u.hostname.endsWith('.test')) {
        return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(u.hostname)}&sz=128`
      }
    } catch {
      return null
    }
  }
  return null
}

function OrganisationAvatar({ org }: { org: Opportunity['organisation'] }) {
  const [imgFailed, setImgFailed] = useState(false)
  const logoUrl = resolveOrgLogoUrl(org)

  if (logoUrl && !imgFailed) {
    return (
      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-800">
        <img
          src={logoUrl}
          alt={`${org.name} logo`}
          className="h-full w-full object-contain"
          onError={() => setImgFailed(true)}
        />
      </div>
    )
  }

  return (
    <div
      aria-label={`${org.name} symbol`}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-primary dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
    >
      <Building2 size={20} />
    </div>
  )
}

export function StudentOpportunities() {
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('')
  const [city, setCity] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<number | null>(null)
  const params = new URLSearchParams({ page: String(page), size: '10' })
  if (q.trim()) params.set('q', q.trim())
  if (mode) params.set('work_mode', mode)
  if (city) params.set('city', city)
  const { data, error, loading, reload } = useApi<Page<Opportunity>>(`/api/opportunities?${params}`)
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Briefcase className="text-primary dark:text-blue-400" size={22} />}
        title="Discover Internships"
        hint="Only opportunities approved by the Internship Coordinator are listed here."
      />

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-3 text-slate-400" size={16} aria-hidden />
          <Input
            aria-label="Search internships"
            placeholder="Search by title, organisation or domain"
            className="pl-9"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <select
          aria-label="Filter by work mode"
          className={`${selectCls} min-w-44`}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All modes</option>
          <option value="onsite">On-site</option>
          <option value="remote">Virtual</option>
          <option value="hybrid">Hybrid</option>
        </select>
        <select
          aria-label="Filter by city"
          className={`${selectCls} min-w-44`}
          value={city}
          onChange={(e) => {
            setCity(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All locations</option>
          <option value="Islamabad">Islamabad</option>
          <option value="Rawalpindi">Rawalpindi</option>
          <option value="Lahore">Lahore</option>
          <option value="Karachi">Karachi</option>
          <option value="Peshawar">Peshawar</option>
          <option value="Remote">Remote</option>
        </select>
      </div>

      {loading && <LoadingRows />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!loading && !error && data && data.items.length === 0 && (
        <EmptyState
          title="No internships found"
          hint="Nothing matches yet. Opportunities appear here after Coordinator approval."
        />
      )}

      {!loading && !error && data && data.items.length > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {data.items.map((o) => (
              <Card key={o.id} className="flex flex-col justify-between p-5">
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <OrganisationAvatar org={o.organisation} />
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">{o.title}</h2>
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                        <span>{o.organisation.name}</span>
                        {o.organisation.verified && <Pill value="verified" />}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
                      <MapPin size={12} className="text-slate-400" />
                      {o.location ?? 'Location not stated'}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2.5 py-1 font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                      {MODE_LABEL[o.work_mode]}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
                      <Clock size={12} className="text-slate-400" />
                      {o.duration_weeks ? `${o.duration_weeks} weeks` : 'Duration not stated'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <Calendar size={12} />
                      {o.application_deadline ? `Deadline: ${o.application_deadline}` : 'No deadline stated'}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setOpenId(openId === o.id ? null : o.id)}
                      aria-expanded={openId === o.id}
                    >
                      {openId === o.id ? 'Hide details' : 'View details'}
                    </Button>
                  </div>
                </div>

                {openId === o.id && (
                  <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
                    <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">
                      {o.description ?? 'No description provided.'}
                    </p>
                    <dl className="grid gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-2 dark:text-slate-400">
                      <div><dt className="inline font-medium">Duration: </dt><dd className="inline">{o.duration_weeks ? `${o.duration_weeks} weeks (verified)` : 'Not stated'}</dd></div>
                      <div><dt className="inline font-medium">Stipend: </dt><dd className="inline">{o.stipend ?? 'Not stated'}</dd></div>
                      <div className="sm:col-span-2"><dt className="inline font-medium">Eligibility: </dt><dd className="inline">{o.eligibility_status === 'confirmed' && o.eligibility_note ? o.eligibility_note : 'Not stated by the source'}</dd></div>
                      <div><dt className="inline font-medium">Source: </dt><dd className="inline">{o.source_name === 'manual' ? 'Added by the Coordinator' : o.source_name}</dd></div>
                    </dl>
                    <div className="flex flex-wrap gap-1.5">
                      {o.required_skills.map((s) => (
                        <Badge key={s} className="bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                          {s}
                        </Badge>
                      ))}
                      {o.preferred_skills.map((s) => (
                        <Badge key={s}>{s} (preferred)</Badge>
                      ))}
                    </div>
                    {o.application_method === 'external' && o.application_url ? (
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Applications for this opportunity are completed on the organisation&apos;s own website. Opening the link does not submit an application.
                        </p>
                        <a
                          href={o.application_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline dark:text-blue-400"
                        >
                          Go to application page <ExternalLink size={14} />
                        </a>
                        <ExternalClaim oppId={o.id} />
                      </div>
                    ) : o.application_method === 'internal' ? (
                      <ApplyBox oppId={o.id} />
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No application link was provided for this opportunity.
                      </p>
                    )}
                  </div>
                )}
              </Card>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2 text-sm text-slate-600 dark:text-slate-400">
            <span>{data.total} opportunities</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span>
                Page {page} of {pages}
              </span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function ApplyBox({ oppId }: { oppId: number }) {
  const [consent, setConsent] = useState(false)
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  async function apply() {
    setBusy(true)
    try {
      const r = await api<{ message: string }>('/api/student/applications', {
        method: 'POST',
        body: JSON.stringify({ opportunity_id: oppId, consent, note: note.trim() || null }),
      })
      setMsg({ ok: true, text: r.message })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError ? e.message : 'Could not submit' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-900/60">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Apply through Internship Placement. Your application and CV are stored for Coordinator review; they are not sent to the organisation automatically.
      </p>
      <textarea
        aria-label="Optional note"
        className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        rows={2}
        maxLength={1000}
        placeholder="Optional cover note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />I
        consent to sharing my profile and CV with the Internship Coordinator for this application.
      </label>
      <Button size="sm" disabled={!consent || busy} onClick={apply}>
        {busy ? 'Submitting…' : 'Submit application'}
      </Button>
      {msg && (
        <p
          role={msg.ok ? 'status' : 'alert'}
          className={`text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}
        >
          {msg.text}
        </p>
      )}
    </div>
  )
}

function ExternalClaim({ oppId }: { oppId: number }) {
  const [msg, setMsg] = useState<string | null>(null)
  async function claim() {
    try {
      const r = await api<{ label: string }>('/api/student/external-claims', {
        method: 'POST',
        body: JSON.stringify({ opportunity_id: oppId }),
      })
      setMsg(r.label)
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'Could not record')
    }
  }
  return (
    <div className="mt-2">
      <Button size="sm" variant="outline" onClick={claim}>
        I applied on the website
      </Button>
      {msg && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{msg}</p>}
    </div>
  )
}
