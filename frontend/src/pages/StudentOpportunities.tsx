import { useState } from 'react'
import {
  Briefcase,
  Building2,
  Calendar,
  Clock,
  ExternalLink,
  Globe,
  MapPin,
  MessageSquare,
  Search,
} from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Badge, Input } from '@/components/ui/primitives'
import { EmptyState, ErrorBox, LoadingRows } from '@/components/States'
import { useApi } from '@/lib/useApi'
import { MODE_LABEL, type Opportunity, type Page } from '@/lib/opportunities'

/** Resolve an organisation picture URL if available (explicit logo_url or website favicon), else null. */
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
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-2xs dark:border-slate-700 dark:bg-slate-800">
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
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-indigo-200/80 bg-gradient-to-br from-sky-100 via-indigo-100 to-purple-100 text-indigo-700 shadow-2xs dark:border-indigo-800/60 dark:from-sky-950/70 dark:via-indigo-950/70 dark:to-purple-950/70 dark:text-indigo-300"
    >
      <Building2 size={22} />
    </div>
  )
}

export function StudentOpportunities() {
  const [q, setQ] = useState('')
  const [mode, setMode] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<number | null>(null)
  const params = new URLSearchParams({ page: String(page), size: '10' })
  if (q.trim()) params.set('q', q.trim())
  if (mode) params.set('work_mode', mode)
  const { data, error, loading, reload } = useApi<Page<Opportunity>>(`/api/opportunities?${params}`)
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1

  return (
    <div className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-100/50 p-5 sm:p-8 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950/40">
      {/* Ambient decorative background blurs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-12 -z-10 h-72 w-72 rounded-full bg-indigo-400/25 blur-3xl dark:bg-indigo-500/15"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-1/4 -z-10 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl dark:bg-blue-500/10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/3 -right-20 -z-10 h-80 w-80 rounded-full bg-blue-600/20 blur-3xl dark:bg-blue-600/10"
      />

      <div className="space-y-6">
        {/* Header */}
        <header className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
            <Briefcase className="text-sky-600 dark:text-sky-400" size={28} />
            <span className="bg-gradient-to-r from-slate-950 via-indigo-950 to-purple-800 bg-clip-text text-transparent dark:from-white dark:via-indigo-200 dark:to-purple-300">
              Discover Internships
            </span>
            <span role="img" aria-label="celebration" className="inline-block text-2xl sm:text-3xl">
              🎉
            </span>
          </h1>
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Only opportunities approved by the Internship Coordinator are listed here.
          </p>
        </header>

        {/* Search & Mode Filter Row */}
        <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-5 sm:flex-row dark:border-slate-800">
          <div className="relative flex-1">
            <Search className=" absolute left-3.5 top-3.5 text-slate-400" size={17} aria-hidden />
            <Input
              aria-label="Search internships"
              placeholder="Search by title, organisation or domain"
              className="h-11 rounded-xl border-slate-200/90 bg-white/90 pl-10 text-sm shadow-xs backdrop-blur-md focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900/90"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setPage(1)
              }}
            />
          </div>
          <select
            aria-label="Filter by work mode"
            className="h-11 min-w-48 rounded-xl border border-blue-500/70 bg-white/95 px-4 text-sm font-medium text-slate-800 shadow-xs outline-none transition focus:ring-2 focus:ring-blue-500/30 dark:border-blue-400/60 dark:bg-slate-900 dark:text-slate-100"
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
            <div className="grid gap-5 lg:grid-cols-2">
              {data.items.map((o) => {
                const hasDefinedMode = o.work_mode !== 'unknown'
                return (
                  <div
                    key={o.id}
                    className="flex flex-col justify-between rounded-2xl border border-white/90 bg-white/88 p-6 shadow-[0_8px_30px_rgb(15,23,42,0.06)] backdrop-blur-md transition hover:shadow-[0_12px_36px_rgb(15,23,42,0.1)] dark:border-slate-800 dark:bg-slate-900/85"
                  >
                    <div className="space-y-4">
                      {/* Top: Organisation Picture/Symbol + Title & Organisation Name */}
                      <div className="flex items-start gap-3.5">
                        <OrganisationAvatar org={o.organisation} />
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate text-lg font-extrabold text-slate-900 dark:text-white">
                            {o.title}
                          </h2>
                          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                            <span>{o.organisation.name}</span>
                            {o.organisation.verified && (
                              <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                                Verified organisation
                              </Badge>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Metadata Pills Row 1: Location, Work Mode, Duration */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300/80 bg-slate-100/90 px-3 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <MapPin size={13} className="text-slate-500 dark:text-slate-400" />
                          {o.location ?? 'Location not stated'}
                        </span>

                        {hasDefinedMode ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-sky-400 via-blue-600 to-indigo-600 px-3.5 py-1 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(37,99,235,0.45)]">
                            <Globe size={13} />
                            {MODE_LABEL[o.work_mode]}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300/80 bg-slate-100/90 px-3 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            <MessageSquare size={13} className="text-sky-600 dark:text-sky-400" />
                            {MODE_LABEL[o.work_mode]}
                          </span>
                        )}

                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300/80 bg-slate-100/90 px-3 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <Clock size={13} className="text-rose-500 dark:text-rose-400" />
                          {o.duration_weeks ? `${o.duration_weeks} weeks` : 'Duration not stated'}
                        </span>
                      </div>

                      {/* Bottom Row: Deadline Pill + View details Pill Button */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-300/80 bg-slate-100/90 px-3 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <Calendar size={13} className="text-purple-600 dark:text-purple-400" />
                          {o.application_deadline ? `Deadline ${o.application_deadline}` : 'No deadline stated'}
                        </span>

                        <button
                          type="button"
                          onClick={() => setOpenId(openId === o.id ? null : o.id)}
                          aria-expanded={openId === o.id}
                          className="rounded-full border-2 border-sky-700/80 bg-white px-5 py-1.5 text-xs font-bold text-slate-900 shadow-2xs transition hover:bg-sky-50 dark:border-sky-400/70 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
                        >
                          {openId === o.id ? 'Hide details' : 'View details'}
                        </button>
                      </div>
                    </div>

                    {/* Expandable Details Drawer */}
                    {openId === o.id && (
                      <div className="mt-4 space-y-3 border-t border-slate-200/80 pt-4 text-sm dark:border-slate-800">
                        <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">
                          {o.description ?? 'No description provided.'}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {o.required_skills.map((s) => (
                            <Badge key={s} className="bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">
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
                  </div>
                )
              })}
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
    <div className="space-y-2 rounded-xl border border-slate-200 bg-white/70 p-3 dark:border-slate-800 dark:bg-slate-900/60">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Apply through InternSync. Your application and CV are stored for Coordinator review; they are not sent to the organisation automatically.
      </p>
      <textarea
        aria-label="Optional note"
        className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        rows={2}
        maxLength={1000}
        placeholder="Optional note"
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
