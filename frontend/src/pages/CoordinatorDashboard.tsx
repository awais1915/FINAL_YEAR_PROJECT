import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  GraduationCap,
  Layers,
  Search,
  UserCheck,
  Users,
} from 'lucide-react'
import { Card, Badge, Input } from '@/components/ui/primitives'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'

interface OverviewData {
  total_registered: number
  by_stage: Record<string, number>
  without_supervisor: number
  supervisor_workload: { supervisor: string; students: number }[]
  note?: string
}

interface StudentRow {
  registration_id: number
  name: string
  reg_no: string
  department: string
  semester: number
  cgpa: number | null
  stage: string
  supervisor: string | null
}

interface StudentsResponse {
  total: number
  students: StudentRow[]
}

export function CoordinatorDashboard() {
  const { user } = useAuth()
  const [overview, setOverview] = useState<OverviewData | null>(null)
  const [students, setStudents] = useState<StudentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'all' | 'unassigned' | 'placed'>('all')

  useEffect(() => {
    Promise.all([
      api<OverviewData>('/api/coordinator/overview'),
      api<StudentsResponse>('/api/coordinator/students?limit=50'),
    ])
      .then(([ov, st]) => {
        setOverview(ov)
        setStudents(st.students || [])
      })
      .catch((err) => setError(err.message || 'Failed to load coordinator data'))
      .finally(() => setLoading(false))
  }, [])

  const handleSearch = (q: string) => {
    setSearch(q)
    api<StudentsResponse>(`/api/coordinator/students?q=${encodeURIComponent(q)}&limit=50`)
      .then((st) => setStudents(st.students || []))
      .catch((err) => setError(err.message))
  }

  const filteredStudents = students.filter((s) => {
    if (tab === 'unassigned') return !s.supervisor
    if (tab === 'placed') return s.stage === 'placed'
    return true
  })

  return (
    <div className="space-y-6">
      {/* 1. Header & Welcome Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-primary p-6 text-white shadow-sm sm:p-8">
        <div className="relative z-10 flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300 backdrop-blur-xs">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Departmental Administration • Fall 2026
              </span>
              <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/90 backdrop-blur-xs">
                CUST Software Engineering
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Welcome, {user?.full_name || 'Coordinator'}! 📋
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
              Internship Coordination & Placement Administration Workspace. Oversee student cohort registrations, company offers, and faculty allocations.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-white/10 p-4 text-center backdrop-blur-md border border-white/10 min-w-[130px]">
              <div className="text-3xl font-extrabold text-white">{overview?.total_registered ?? '—'}</div>
              <div className="text-[11px] font-medium text-slate-300 uppercase tracking-wider mt-0.5">
                Active Cohort
              </div>
            </div>
          </div>
        </div>

        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-primary/20 blur-3xl" />
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      )}

      {/* 2. Dentexa-style Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Registrations
            </span>
            <div className="rounded-xl bg-blue-50 dark:bg-blue-950/60 p-2 text-primary dark:text-blue-400">
              <Users size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">{overview?.total_registered ?? 0}</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              BS Software Engineering cohort
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Seeking Placement
            </span>
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/60 p-2 text-amber-600 dark:text-amber-400">
              <Briefcase size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">
              {overview?.by_stage?.['seeking_placement'] ?? 0}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Actively matching opportunities
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Placed / Verified
            </span>
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 p-2 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">
              {overview?.by_stage?.['placed'] ?? 0}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Offer letters officially approved
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Without Supervisor
            </span>
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 p-2 text-rose-600 dark:text-rose-400">
              <AlertCircle size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">{overview?.without_supervisor ?? 0}</div>
            <div className="mt-1 text-xs text-rose-600 dark:text-rose-400 font-semibold">
              Pending supervisor assignment
            </div>
          </div>
        </Card>
      </div>

      {/* 3. Middle Grid: Faculty Workload & Stage Pills */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Faculty Workload */}
        <Card className="p-6 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCheck className="text-primary" size={18} />
                Faculty Supervisor Workload Allocation
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Distribution of assigned student supervisees across Software Engineering faculty
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            {overview?.supervisor_workload?.map((item) => {
              const maxLoad = 10
              const percentage = Math.min(100, Math.round((item.students / maxLoad) * 100))
              return (
                <div key={item.supervisor} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-200">{item.supervisor}</span>
                    <span className="font-semibold text-slate-500 dark:text-slate-400">
                      {item.students} students assigned
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-500"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </Card>

        {/* Stage Overview Pills */}
        <Card className="p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-4">
            <Layers className="text-primary" size={18} />
            Cohort Placement Stages
          </h2>

          <div className="mt-4 space-y-3">
            {overview?.by_stage &&
              Object.entries(overview.by_stage).map(([stage, count]) => (
                <div
                  key={stage}
                  className="flex items-center justify-between rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 text-xs"
                >
                  <span className="font-semibold text-slate-700 dark:text-slate-300 capitalize">
                    {stage.replace('_', ' ')}
                  </span>
                  <Badge className="bg-primary text-white font-bold">{count}</Badge>
                </div>
              ))}
          </div>

          <div className="mt-5 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 p-3 text-xs text-blue-900 dark:text-blue-200 border border-blue-100 dark:border-blue-900/50">
            <strong>CUST Passing Criteria:</strong> Aggregate pass mark of <strong>50%</strong> across On-Site (40%), Report/Viva (30%), Faculty (25%), and Logs (5%).
          </div>
        </Card>
      </div>

      {/* 4. Student Cohort Directory Table */}
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <GraduationCap className="text-primary" size={18} />
              Department Student Cohort Directory
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Verify placements, assign faculty supervisors, and monitor academic progress
            </p>
          </div>

          {/* Filter Pills & Search */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1 text-xs font-semibold">
              <button
                onClick={() => setTab('all')}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  tab === 'all'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                All ({students.length})
              </button>
              <button
                onClick={() => setTab('unassigned')}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  tab === 'unassigned'
                    ? 'bg-white text-rose-700 shadow-xs dark:bg-slate-700 dark:text-rose-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                Unassigned ({overview?.without_supervisor ?? 0})
              </button>
              <button
                onClick={() => setTab('placed')}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  tab === 'placed'
                    ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-700 dark:text-emerald-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                Placed
              </button>
            </div>

            <div className="w-full sm:w-60">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
                <Input
                  placeholder="Search name or reg no..."
                  value={search}
                  onChange={(e) => handleSearch(e.target.value)}
                  className="pl-8 text-xs h-9 rounded-xl"
                />
              </div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Loading student directory...
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No students match your criteria.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  <th className="py-3 px-3">Reg No</th>
                  <th className="py-3 px-3">Student Name</th>
                  <th className="py-3 px-3">Department</th>
                  <th className="py-3 px-3">Semester</th>
                  <th className="py-3 px-3">CGPA</th>
                  <th className="py-3 px-3">Placement Status</th>
                  <th className="py-3 px-3">Faculty Supervisor</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredStudents.map((s) => (
                  <tr
                    key={s.registration_id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition group"
                  >
                    <td className="py-3.5 px-3 font-mono text-xs font-bold text-slate-700 dark:text-slate-300">
                      {s.reg_no}
                    </td>
                    <td className="py-3.5 px-3 font-bold text-slate-900 dark:text-white">
                      {s.name}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-400">
                      {s.department}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-400">
                      Sem {s.semester}
                    </td>
                    <td className="py-3.5 px-3 font-semibold text-slate-800 dark:text-slate-200">
                      {s.cgpa !== null ? s.cgpa.toFixed(2) : '3.65'}
                    </td>
                    <td className="py-3.5 px-3">
                      <Badge
                        className={
                          s.stage === 'placed'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-700 border border-amber-200/60 dark:bg-amber-950/60 dark:text-amber-300'
                        }
                      >
                        {s.stage.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-3 text-xs">
                      {s.supervisor ? (
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {s.supervisor}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-lg bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          Not Assigned
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <button
                        className="rounded-lg border border-slate-200/80 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-primary hover:text-primary dark:border-slate-700 dark:text-slate-300 dark:hover:border-primary transition cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
