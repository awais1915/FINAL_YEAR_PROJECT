import { Link } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  GraduationCap,
  LifeBuoy,
  Users,
} from 'lucide-react'
import { ErrorBox } from '@/components/States'
import { BarChart, DonutChart } from '@/components/charts'
import {
  DashboardHeader,
  DashboardSkeleton,
  KpiCard,
  Meter,
  Panel,
  ProgressRing,
  Reveal,
  StatusPill,
  StatusTile,
  pct,
  pctText,
} from '@/components/dashboard'
import { useAuth } from '@/lib/auth'
import { label } from '@/lib/format'
import { useApi } from '@/lib/useApi'

export interface Analytics {
  placement: {
    total: number
    unplaced: number
    pending_verification: number
    placed: number
    approved: number
    placed_total: number
    placement_rate_pct: number | null
  }
  registration_stages: Record<string, number>
  application_funnel: Record<string, number>
  opportunities_by_status: Record<string, number>
  domain_demand: { domain: string; published: number }[]
  applications_by_domain: { domain: string; applications: number }[]
  top_organisations: { organisation: string; placed: number }[]
  supervisor_workload: { supervisor: string; students: number }[]
  unassigned_students: number
  result_histogram: { bins: { label: string; count: number }[]; complete: number; incomplete: number }
  log_submissions_by_week: { week: number; submitted: number; reviewed: number }[]
  attention: Record<string, number>
}

export const toBars = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => ({ label: label(k), value: v }))

/** Application statuses in workflow order, with a semantic colour per stage. */
const FUNNEL: { key: string; color: string }[] = [
  { key: 'submitted', color: '#60a5fa' },
  { key: 'forwarded', color: '#3b82f6' },
  { key: 'under_review', color: '#6366f1' },
  { key: 'shortlisted', color: '#8b5cf6' },
  { key: 'interview_scheduled', color: '#a855f7' },
  { key: 'offer_received', color: '#14b8a6' },
  { key: 'offer_accepted', color: '#10b981' },
  { key: 'offer_declined', color: '#f59e0b' },
  { key: 'rejected', color: '#f43f5e' },
  { key: 'withdrawn', color: '#94a3b8' },
  { key: 'expired', color: '#cbd5e1' },
]

export function CoordinatorHome() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<Analytics>('/api/coordinator/analytics')
  if (loading && !data) return <DashboardSkeleton kpis={5} />
  if (error || !data) return <ErrorBox message={error ?? 'Unavailable'} onRetry={reload} />

  const p = data.placement
  // The API still returns every attention counter (other modules use them); the dashboard shows only the two
  // the Coordinator acts on directly.
  const openIssues = data.attention.open_issues ?? 0
  const oppsPending = data.attention.opportunities_pending_review ?? 0
  const queueCount = (openIssues > 0 ? 1 : 0) + (oppsPending > 0 ? 1 : 0)

  // Known stages first (workflow order), then any other status the API returns.
  const funnelKeys = [
    ...FUNNEL.filter((f) => f.key in data.application_funnel),
    ...Object.keys(data.application_funnel)
      .filter((k) => !FUNNEL.some((f) => f.key === k))
      .map((k) => ({ key: k, color: '#94a3b8' })),
  ]
  const totalApps = Object.values(data.application_funnel).reduce((s, v) => s + v, 0)
  const workloadMax = Math.max(1, ...data.supervisor_workload.map((s) => s.students))

  return (
    <div className="space-y-5">
      <Reveal i={0}>
        <DashboardHeader
          title="Dashboard"
          subtitle={
            <>
              Welcome back, <span className="font-medium text-slate-700 dark:text-slate-200">{user?.full_name}</span> · Department-wide
              internship placement statistics from the live database.
            </>
          }
          action={
            <Link
              to="../students?import=1"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white shadow-sm transition hover:bg-primary/90"
            >
              <FileSpreadsheet size={16} /> Import Students
            </Link>
          }
        />
      </Reveal>

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Reveal i={1}>
          <KpiCard
            title="Registered Students"
            value={p.total}
            icon={<GraduationCap size={20} />}
            tone="blue"
            footnote="Across all batches and sections"
            to="../students"
          />
        </Reveal>
        <Reveal i={2}>
          <KpiCard
            title="Without Placement"
            value={p.unplaced}
            suffix={`(${pctText(p.unplaced, p.total)})`}
            icon={<AlertCircle size={20} />}
            tone="rose"
            pill={
              p.unplaced > 0 ? (
                <StatusPill tone="amber" icon={<AlertTriangle size={12} />}>Needs follow-up</StatusPill>
              ) : (
                <StatusPill tone="green" icon={<CheckCircle2 size={12} />}>Everyone placed</StatusPill>
              )
            }
            visual={
              <div className="w-16">
                <Meter pct={pct(p.unplaced, p.total)} tone="rose" label="Share of students without a placement" />
              </div>
            }
            to="../students"
          />
        </Reveal>
        <Reveal i={3}>
          <KpiCard
            title="Placed (Verified)"
            value={p.placed_total}
            suffix={p.placement_rate_pct === null ? undefined : `${p.placement_rate_pct}%`}
            icon={<CheckCircle2 size={20} />}
            tone="green"
            pill={<StatusPill tone="green">{p.approved} officially approved</StatusPill>}
            visual={<ProgressRing pct={p.placement_rate_pct ?? 0} tone="green" label={`Placement rate ${p.placement_rate_pct ?? 0}%`} />}
            to="../placement?tab=placements&status=verified"
          />
        </Reveal>
        <Reveal i={4}>
          <KpiCard
            title="Pending Verification"
            value={p.pending_verification}
            icon={<Clock size={20} />}
            tone={p.pending_verification > 0 ? 'amber' : 'slate'}
            pill={
              p.pending_verification > 0 ? (
                <StatusPill tone="amber">Awaiting supervisors</StatusPill>
              ) : (
                <StatusPill tone="slate">All cleared</StatusPill>
              )
            }
            footnote="Offer letters waiting for supervisor checks"
            to="../placement?tab=placements&status=offer_uploaded"
          />
        </Reveal>
        <Reveal i={5}>
          <KpiCard
            title="Unassigned Supervisor"
            value={data.unassigned_students}
            icon={<Users size={20} />}
            tone="purple"
            pill={
              data.unassigned_students > 0 ? (
                <StatusPill tone="purple">Requires allocation</StatusPill>
              ) : (
                <StatusPill tone="green">All allocated</StatusPill>
              )
            }
            footnote="Registrations without an open assignment"
            to="../supervisors?tab=allocation"
          />
        </Reveal>
      </div>

      {/* Action queue: only what the Coordinator acts on directly. Placement verification, application review, logs and
          meetings are supervisor/workspace tasks and stay available in their own modules. */}
      <Reveal i={6}>
        <Panel
          title="Action Queue"
          hint={
            queueCount > 0 ? (
              <StatusPill tone="rose">
                {queueCount} {queueCount === 1 ? 'area needs' : 'areas need'} attention
              </StatusPill>
            ) : (
              <StatusPill tone="green">Nothing pending</StatusPill>
            )
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <StatusTile
              title="Open Student Issues"
              value={openIssues}
              tone="rose"
              pill={
                openIssues > 0 ? (
                  <StatusPill tone="rose" icon={<LifeBuoy size={12} />}>Respond</StatusPill>
                ) : (
                  <StatusPill>None</StatusPill>
                )
              }
              to="../support"
            />
            <StatusTile
              title="Opportunities Pending Review"
              value={oppsPending}
              tone="amber"
              pill={
                oppsPending > 0 ? (
                  <StatusPill tone="amber" icon={<AlertTriangle size={12} />}>Needs review</StatusPill>
                ) : (
                  <StatusPill tone="green">Up to date</StatusPill>
                )
              }
              to="../opportunities?status=pending_review"
            />
          </div>
        </Panel>
      </Reveal>

      {/* Placement + funnel | domains */}
      <div className="grid gap-4 xl:grid-cols-5">
        <Reveal i={7} className="xl:col-span-3">
          <Panel title="Placement Breakdown & Application Funnel" to="../placement" linkText="Workspace">
            <div className="grid gap-6 md:grid-cols-2 md:divide-x md:divide-slate-100 dark:md:divide-slate-800">
              <DonutChart
                bare
                title="Placement breakdown"
                centerLabel="Students"
                showPercent
                data={[
                  { label: 'Without placement', value: p.unplaced, color: '#f87171' },
                  { label: 'Pending verification', value: p.pending_verification, color: '#f59e0b', to: '../placement?tab=placements&status=offer_uploaded' },
                  { label: 'Placed (verified)', value: p.placed, color: '#10b981', to: '../placement?tab=placements&status=verified' },
                  { label: 'Officially approved', value: p.approved, color: '#2563eb', to: '../placement?tab=placements&status=officially_approved' },
                ]}
              />
              <div className="md:pl-6">
                <p className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Application Funnel <span className="font-normal text-slate-500 dark:text-slate-400">· {totalApps} total</span>
                </p>
                {funnelKeys.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No applications yet</p>
                ) : (
                  <ul className="space-y-1.5">
                    {funnelKeys.map((f) => {
                      const v = data.application_funnel[f.key] ?? 0
                      return (
                        <li key={f.key}>
                          <Link
                            to={`../placement?tab=applications&status=${f.key}`}
                            className="-mx-2 block rounded-lg px-2 py-1 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                          >
                            <div className="mb-1 flex justify-between text-sm">
                              <span className="capitalize text-slate-600 dark:text-slate-300">{label(f.key)}</span>
                              <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{v}</span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                              <div className="ips-grow-x h-2 rounded-full" style={{ width: `${pct(v, totalApps)}%`, background: f.color }} />
                            </div>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </div>
          </Panel>
        </Reveal>
        <Reveal i={8} className="xl:col-span-2">
          <Panel title="Published Opportunities by Domain" to="../opportunities?status=published" linkText="Opportunities">
            <BarChart
              bare
              title="Published opportunities by domain"
              color="#8b5cf6"
              emptyText="No published opportunities yet"
              data={data.domain_demand.map((d) => ({ label: d.domain, value: d.published }))}
            />
            {data.applications_by_domain.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Applications by domain</p>
                <ul className="flex flex-wrap gap-2">
                  {data.applications_by_domain.map((d) => (
                    <li key={d.domain} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {d.domain}: <span className="font-semibold">{d.applications}</span>{' '}
                      <span className="text-slate-500">({pctText(d.applications, totalApps)})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>
        </Reveal>
      </div>

      {/* Results | logs | workload + organisations */}
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <Reveal i={9}>
          <Panel
            title="Final Result Distribution"
            hint={`${data.result_histogram.complete} complete · ${data.result_histogram.incomplete} incomplete`}
            to="../reports"
            linkText="Reports"
          >
            <BarChart
              bare
              title="Final result distribution (%)"
              color="#2563eb"
              emptyText="No complete results yet"
              data={data.result_histogram.bins.map((b) => ({ label: b.label, value: b.count }))}
            />
          </Panel>
        </Reveal>
        <Reveal i={10}>
          <Panel title="Weekly Log Submissions" hint="Submitted + reviewed">
            <BarChart
              bare
              title="Weekly log submissions"
              color="#14b8a6"
              emptyText="No weekly logs submitted yet"
              data={data.log_submissions_by_week.map((w) => ({ label: `W${w.week}`, value: w.submitted + w.reviewed }))}
            />
          </Panel>
        </Reveal>
        <Reveal i={11} className="lg:col-span-2 2xl:col-span-1">
          <div className="grid h-full gap-4 lg:grid-cols-2 2xl:grid-cols-1">
            <Panel title="Supervisor Workload" icon={<BadgeCheck size={17} className="text-primary dark:text-blue-400" />} to="../supervisors" linkText="Supervisors">
              {data.supervisor_workload.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">No supervisors yet</p>
              ) : (
                <ul className="max-h-56 space-y-3 overflow-y-auto pr-1">
                  {data.supervisor_workload.map((s, i) => (
                    <li key={s.supervisor}>
                      <div className="mb-1 flex justify-between gap-3 text-sm">
                        <span className="truncate text-slate-700 dark:text-slate-200">{s.supervisor}</span>
                        <span className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {s.students} {s.students === 1 ? 'student' : 'students'}
                        </span>
                      </div>
                      <Meter pct={pct(s.students, workloadMax)} tone={i % 2 ? 'teal' : 'blue'} label={`${s.supervisor} workload`} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Top Hosting Organisations" icon={<Building2 size={17} className="text-emerald-600 dark:text-emerald-400" />}>
              {data.top_organisations.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">No verified placements yet</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.top_organisations.map((o) => (
                    <li key={o.organisation} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          <Building2 size={15} />
                        </span>
                        <span className="truncate font-medium text-slate-800 dark:text-slate-100">{o.organisation}</span>
                      </span>
                      <StatusPill tone="green" icon={<CheckCircle2 size={12} />}>
                        {o.placed} verified
                      </StatusPill>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </Reveal>
      </div>

    </div>
  )
}
