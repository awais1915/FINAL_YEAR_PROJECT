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

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-navy via-navy-light to-primary p-6 text-white shadow-md">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <span className="inline-flex items-center rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-200">
              Department Internship Committee • Main Administration
            </span>
            <h1 className="text-2xl font-bold sm:text-3xl">Welcome, {user?.full_name || 'Coordinator'}! 📋</h1>
            <p className="text-sm text-slate-200">
              Department of Software Engineering, Capital University of Science & Technology (CUST)
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-white/10 px-4 py-2 text-center backdrop-blur-sm">
              <div className="text-2xl font-bold">{overview?.total_registered ?? '—'}</div>
              <div className="text-xs text-slate-200">Active Registrations</div>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Overview Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Enrolled</span>
            <div className="rounded-lg bg-blue-50 dark:bg-blue-950/60 p-2 text-primary dark:text-blue-400">
              <Users size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-800 dark:text-slate-100">{overview?.total_registered ?? 0}</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">BS Software Engineering cohort</div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Seeking Placement</span>
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/60 p-2 text-amber-600 dark:text-amber-400">
              <Briefcase size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-800 dark:text-slate-100">
              {overview?.by_stage?.['seeking_placement'] ?? 0}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Actively exploring opportunities</div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Placed / Verified</span>
            <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/60 p-2 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-800 dark:text-slate-100">
              {overview?.by_stage?.['placed'] ?? 0}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Offer letter approved by Coordinator</div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Without Supervisor</span>
            <div className="rounded-lg bg-rose-50 dark:bg-rose-950/60 p-2 text-rose-600 dark:text-rose-400">
              <AlertCircle size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-800 dark:text-slate-100">{overview?.without_supervisor ?? 0}</div>
            <div className="mt-1 text-xs text-rose-600 dark:text-rose-400 font-medium">Requires assignment by Coordinator</div>
          </div>
        </Card>
      </div>

      {/* Middle Row: Supervisor Workload & Stage Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Supervisor Workload (2 cols) */}
        <Card className="p-6 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-800 dark:text-slate-100">
                <UserCheck className="text-primary dark:text-blue-400" size={20} />
                Faculty Supervisor Workload Allocation
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Active students assigned to faculty supervisors in Software Engineering
              </p>
            </div>
          </div>
          <div className="mt-4 space-y-4">
            {overview?.supervisor_workload?.map((item) => {
              const maxLoad = 10
              const percentage = Math.min(100, Math.round((item.students / maxLoad) * 100))
              return (
                <div key={item.supervisor} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{item.supervisor}</span>
                    <span className="font-medium text-slate-500 dark:text-slate-400">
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

        {/* CUST Internship Calendar & Stages */}
        <Card className="p-6">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-4">
            <Layers className="text-primary dark:text-blue-400" size={20} />
            Placement Stages
          </h2>
          <div className="mt-4 space-y-3">
            {overview?.by_stage &&
              Object.entries(overview.by_stage).map(([stage, count]) => (
                <div
                  key={stage}
                  className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-2.5 text-xs"
                >
                  <span className="font-semibold text-slate-700 dark:text-slate-200 capitalize">
                    {stage.replace('_', ' ')}
                  </span>
                  <Badge className="bg-navy dark:bg-primary text-white font-bold">{count}</Badge>
                </div>
              ))}
          </div>
          <div className="mt-6 rounded-lg bg-blue-50/70 dark:bg-blue-950/40 p-3 text-xs text-blue-900 dark:text-blue-200 border border-blue-100 dark:border-blue-900/50">
            <strong>CUST Passing Criteria:</strong> Minimum aggregate score of <strong>50%</strong> across On-Site (40%), Report/Viva (30%), Faculty Eval (25%), and Logs (5%).
          </div>
        </Card>
      </div>

      {/* Cohort Students Directory */}
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-800 dark:text-slate-100">
              <GraduationCap className="text-primary dark:text-blue-400" size={20} />
              Department Student Cohort Directory
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manage student registrations, verify placement offers, and manage supervisor allocations
            </p>
          </div>
          <div className="w-full sm:w-72">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 text-slate-400 dark:text-slate-500" size={16} />
              <Input
                placeholder="Search by student name or reg no..."
                value={search}
                onChange={(e) => handleSearch(e.target.value)}
                className="pl-9 text-xs"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Loading student directory...</div>
        ) : students.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">No students found matching your criteria.</div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-3">Reg No</th>
                  <th className="py-3 px-3">Student Name</th>
                  <th className="py-3 px-3">Department</th>
                  <th className="py-3 px-3">Semester</th>
                  <th className="py-3 px-3">CGPA</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Supervisor</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {students.map((s) => (
                  <tr key={s.registration_id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition">
                    <td className="py-3.5 px-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">{s.reg_no}</td>
                    <td className="py-3.5 px-3 font-semibold text-slate-900 dark:text-slate-100">{s.name}</td>
                    <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-400">{s.department}</td>
                    <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-400">Sem {s.semester}</td>
                    <td className="py-3.5 px-3 font-medium text-slate-800 dark:text-slate-200">
                      {s.cgpa !== null ? s.cgpa.toFixed(2) : '—'}
                    </td>
                    <td className="py-3.5 px-3">
                      <Badge
                        className={
                          s.stage === 'placed'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 capitalize'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 capitalize'
                        }
                      >
                        {s.stage.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-3 text-xs">
                      {s.supervisor ? (
                        <span className="font-medium text-slate-700 dark:text-slate-300">{s.supervisor}</span>
                      ) : (
                        <span className="inline-flex items-center rounded bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                          Not Assigned
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <button className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-primary dark:hover:border-primary hover:text-primary dark:hover:text-blue-400 transition cursor-pointer">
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
