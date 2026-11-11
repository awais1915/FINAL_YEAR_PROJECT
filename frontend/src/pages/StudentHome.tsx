import { Link } from 'react-router-dom'
import {
  BellRing,
  Calendar,
  Check,
  ClipboardCheck,
  FileText,
  Inbox,
  Pencil,
  Search,
  Send,
  Target,
} from 'lucide-react'
import { ErrorBox, LoadingRows } from '@/components/States'
import { fmtDateTime, label } from '@/lib/format'
import { useApi } from '@/lib/useApi'

interface Summary {
  name: string
  placement_state: string
  applications: Record<string, number>
  pending_offers: number
  next_meeting: { id: number; title: string; scheduled_at: string; link: string | null } | null
  logs_submitted: number
  logs_open: boolean
  unread_notifications: number
}

export function StudentHome() {
  const { data, error, loading, reload } = useApi<Summary>('/api/student/summary')
  if (loading) return <LoadingRows />
  if (error || !data) return <ErrorBox message={error ?? 'Dashboard unavailable'} onRetry={reload} />

  const apps = Object.entries(data.applications).map(([k, v]) => ({ key: k, label: label(k), value: v }))
  const totalApps = apps.reduce((s, a) => s + a.value, 0)

  const isPlaced = data.placement_state === 'placed' || data.placement_state === 'approved'
  const isPending = data.placement_state === 'pending_verification'

  const placementHint =
    data.placement_state === 'unplaced'
      ? 'No accepted and verified placement yet.'
      : isPending
        ? 'Waiting for the Coordinator to verify your offer.'
        : 'Verified by the Coordinator.'

  return (
    <div className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-100/50 p-5 sm:p-8 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950/40">
      {/* Ambient decorative background blurs matching the reference design */}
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
        {/* Welcome Header */}
        <header className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
            <span className="bg-gradient-to-r from-slate-950 via-indigo-950 to-purple-800 bg-clip-text text-transparent dark:from-white dark:via-indigo-200 dark:to-purple-300">
              Welcome, {data.name}
            </span>
            <span role="img" aria-label="celebration" className="inline-block text-2xl sm:text-3xl">
              🎉
            </span>
          </h1>
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            Your internship journey at a glance.
          </p>
        </header>

        {/* Top 4 KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Card 1: Placement Status */}
          <div className="flex flex-col justify-between rounded-2xl border border-white/90 bg-white/85 p-5 shadow-[0_8px_30px_rgb(15,23,42,0.06)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/85">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Placement Status
              </p>
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-100/90 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                <Target size={18} />
              </span>
            </div>
            <div className="my-2.5">
              {isPlaced ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-sky-400 via-blue-600 to-indigo-600 px-3.5 py-1 text-sm font-semibold text-white shadow-[0_4px_16px_rgba(37,99,235,0.45)]">
                  {label(data.placement_state)}
                  <Check size={14} strokeWidth={3} />
                </span>
              ) : isPending ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 py-1 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(245,158,11,0.4)]">
                  {label(data.placement_state)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-200 px-3.5 py-1 text-sm font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {label(data.placement_state)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">{placementHint}</p>
          </div>

          {/* Card 2: Applications */}
          <div className="flex flex-col justify-between rounded-2xl border border-white/90 bg-gradient-to-br from-white/90 via-indigo-50/40 to-purple-50/60 p-5 shadow-[0_8px_30px_rgb(15,23,42,0.06)] backdrop-blur-md dark:border-slate-800 dark:from-slate-900/90 dark:via-slate-900/80 dark:to-indigo-950/40">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Applications
              </p>
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-100/90 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
                <FileText size={18} />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-slate-900 dark:text-white">{totalApps}</p>
            <div className="h-3" />
          </div>

          {/* Card 3: Offers Awaiting Decision */}
          <div className="flex flex-col justify-between rounded-2xl border border-amber-100/90 bg-gradient-to-br from-amber-50/80 via-orange-50/50 to-white/90 p-5 shadow-[0_8px_30px_rgb(15,23,42,0.06)] backdrop-blur-md dark:border-amber-900/40 dark:from-amber-950/30 dark:via-slate-900/85 dark:to-slate-900/90">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Offers Awaiting
                <br />
                Decision
              </p>
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-100/90 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300">
                <Inbox size={18} />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-amber-700 dark:text-amber-400">{data.pending_offers}</p>
            <div className="h-2" />
          </div>

          {/* Card 4: Unread Notifications */}
          <div className="flex flex-col justify-between rounded-2xl border border-white/90 bg-gradient-to-br from-white/90 via-sky-50/40 to-indigo-50/60 p-5 shadow-[0_8px_30px_rgb(15,23,42,0.06)] backdrop-blur-md dark:border-slate-800 dark:from-slate-900/90 dark:via-slate-900/80 dark:to-sky-950/30">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Unread Notifications
              </p>
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-100/90 text-pink-700 dark:bg-pink-900/50 dark:text-pink-300">
                <BellRing size={18} />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-slate-900 dark:text-white">
              {data.unread_notifications}
            </p>
            <div className="h-3" />
          </div>
        </div>

        {/* Bottom 2 Cards */}
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Left: My applications by status */}
          <div className="rounded-2xl border border-white/90 bg-white/85 p-6 shadow-[0_8px_30px_rgb(15,23,42,0.06)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/85">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">My applications by status</h3>

            {apps.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                No applications submitted yet. Explore available internships to get started.
              </p>
            ) : (
              <div className="mt-4 space-y-5">
                {apps.map((a, idx) => {
                  const pct = totalApps > 0 ? Math.round((a.value / totalApps) * 100) : 0
                  const isAccepted =
                    a.key.includes('accept') ||
                    a.key.includes('offer') ||
                    a.key.includes('placed') ||
                    (idx === 0 && apps.length > 1 && a.key !== 'submitted')

                  return (
                    <div key={a.key} className="space-y-2">
                      <div className="relative flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-800 dark:text-slate-200">{a.label}</span>
                          {isAccepted ? (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs">
                              <Check size={12} strokeWidth={3} />
                            </span>
                          ) : (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-500 text-white shadow-xs">
                              <Send size={11} />
                            </span>
                          )}
                        </div>

                        {idx === 0 && pct > 0 && (
                          <span className="rounded-md bg-emerald-100/90 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                            {pct}%
                          </span>
                        )}

                        <span className="font-bold text-slate-900 dark:text-white">{a.value}</span>
                      </div>

                      {/* Glowing progress bar */}
                      <div
                        className={`relative h-3.5 w-full overflow-hidden rounded-full ${
                          isAccepted
                            ? 'bg-emerald-100/90 dark:bg-emerald-950/60'
                            : 'bg-gradient-to-r from-blue-200/80 to-indigo-600/80 dark:from-blue-950 dark:to-indigo-900'
                        }`}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            isAccepted
                              ? 'bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-400 shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                              : 'bg-gradient-to-r from-cyan-400 via-sky-500 to-blue-600 shadow-[0_0_12px_rgba(56,189,248,0.5)]'
                          }`}
                          style={{ width: `${Math.max(12, pct)}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Right: Next steps */}
          <div className="flex flex-col justify-between rounded-2xl border border-white/90 bg-white/85 p-6 shadow-[0_8px_30px_rgb(15,23,42,0.06)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/85">
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Next steps</h3>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <Calendar size={16} />
                </span>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300">
                {data.next_meeting ? (
                  <>
                    Next meeting:{' '}
                    <strong className="font-bold text-indigo-950 dark:text-indigo-300">
                      {data.next_meeting.title}
                    </strong>{' '}
                    on {fmtDateTime(data.next_meeting.scheduled_at)}.
                  </>
                ) : (
                  'No upcoming meeting scheduled.'
                )}
              </p>

              <p className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <ClipboardCheck size={16} className="shrink-0 text-slate-500 dark:text-slate-400" />
                <span>
                  {data.logs_open
                    ? `${data.logs_submitted} weekly logs submitted.`
                    : 'Weekly logs open after your placement is verified.'}
                </span>
              </p>
            </div>

            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link
                to="../internships"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300/90 bg-slate-100/90 px-4 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-white hover:shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Find internships <Search size={13} className="text-slate-500 dark:text-slate-400" />
              </Link>
              <Link
                to="../profile"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300/90 bg-slate-100/90 px-4 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-white hover:shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Update profile &amp; CV <Pencil size={13} className="text-slate-500 dark:text-slate-400" />
              </Link>
              <Link
                to="../applications"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300/90 bg-slate-100/90 px-4 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-white hover:shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                My applications <FileText size={13} className="text-slate-500 dark:text-slate-400" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
