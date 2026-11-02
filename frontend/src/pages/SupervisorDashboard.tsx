import { useEffect, useState } from 'react'
import {
  Calendar,
  CheckCircle,
  Clock,
  FileCheck2,
  GraduationCap,
  MessageSquare,
  Search,
  Users,
} from 'lucide-react'
import { Card, Badge, Input } from '@/components/ui/primitives'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'

interface AssignedStudent {
  registration_id: number
  name: string
  reg_no: string
  department: string
  semester: number
  cgpa: number | null
  stage: string
  supervisor: string | null
}

interface SupervisorResponse {
  students: AssignedStudent[]
}

export function SupervisorDashboard() {
  const { user } = useAuth()
  const [students, setStudents] = useState<AssignedStudent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')

  useEffect(() => {
    api<SupervisorResponse>('/api/supervisor/students')
      .then((res) => setStudents(res.students || []))
      .catch((err) => setError(err.message || 'Failed to load assigned students'))
      .finally(() => setLoading(false))
  }, [])

  const filteredStudents = students.filter(
    (s) =>
      s.name.toLowerCase().includes(filter.toLowerCase()) ||
      s.reg_no.toLowerCase().includes(filter.toLowerCase())
  )

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-navy via-navy-light to-primary p-6 text-white shadow-md">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <span className="inline-flex items-center rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-200">
              Department of Software Engineering • Faculty Portal
            </span>
            <h1 className="text-2xl font-bold sm:text-3xl">Welcome, {user?.full_name || 'Faculty Supervisor'}! 👨‍🏫</h1>
            <p className="text-sm text-slate-200">
              Monitor your assigned students' internship progress, review bi-weekly activity logs, and record meeting feedback.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-xl bg-white/10 px-4 py-2 text-center backdrop-blur-sm">
              <div className="text-2xl font-bold">{students.length}</div>
              <div className="text-xs text-slate-200">Assigned Students</div>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* KPI Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Supervised Cohort</span>
            <div className="rounded-lg bg-blue-50 p-2 text-primary">
              <Users size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-800">{students.length}</div>
            <div className="mt-1 text-xs text-slate-500">Assigned by Dept. Coordinator</div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Bi-Weekly Meetings Due</span>
            <div className="rounded-lg bg-amber-50 p-2 text-amber-600">
              <Calendar size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-800">2</div>
            <div className="mt-1 text-xs text-slate-500">Required every 14 days per CUST Policy</div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Pending Progress Logs</span>
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
              <Clock size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-800">1</div>
            <div className="mt-1 text-xs text-slate-500">Bi-weekly log awaiting review</div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Evaluations Completed</span>
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-600">
              <FileCheck2 size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-800">0 / {students.length}</div>
            <div className="mt-1 text-xs text-slate-500">25% faculty evaluation weight</div>
          </div>
        </Card>
      </div>

      {/* Assigned Students Table */}
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-800">
              <GraduationCap className="text-primary" size={20} />
              Assigned Students Directory
            </h2>
            <p className="text-xs text-slate-500">
              Only students assigned to you are displayed here (enforced via database scoping)
            </p>
          </div>
          <div className="w-full sm:w-64">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
              <Input
                placeholder="Search name or reg no..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="pl-9 text-xs"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading assigned students from database...</div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {filter ? 'No students match your filter query.' : 'No students assigned yet.'}
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-3">Student Name</th>
                  <th className="py-3 px-3">Reg No</th>
                  <th className="py-3 px-3">Semester</th>
                  <th className="py-3 px-3">CGPA</th>
                  <th className="py-3 px-3">Placement Stage</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.map((s) => (
                  <tr key={s.registration_id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3.5 px-3 font-semibold text-slate-900">{s.name}</td>
                    <td className="py-3.5 px-3 font-mono text-xs text-slate-600">{s.reg_no}</td>
                    <td className="py-3.5 px-3 text-slate-600">Sem {s.semester}</td>
                    <td className="py-3.5 px-3 font-medium text-slate-800">
                      {s.cgpa !== null ? s.cgpa.toFixed(2) : '—'}
                    </td>
                    <td className="py-3.5 px-3">
                      <Badge className="bg-amber-100 text-amber-800 capitalize font-medium">
                        {s.stage.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          title="Record Meeting"
                          className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:border-primary hover:text-primary transition"
                        >
                          <MessageSquare size={14} />
                        </button>
                        <button
                          title="Review Progress"
                          className="rounded-md bg-navy px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-light transition"
                        >
                          View Progress
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* CUST Faculty Supervisor Handbook Guidance */}
      <Card className="p-6 bg-slate-50/60 border border-slate-200">
        <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
          <CheckCircle size={16} className="text-primary" />
          Supervisor Responsibilities (CUST Faculty Handbook 2026)
        </h3>
        <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600">
          <div className="rounded-lg bg-white p-3 border border-slate-200 shadow-2xs">
            <div className="font-semibold text-slate-800 mb-1">1. Regular Supervision</div>
            Conduct bi-weekly progress meetings (every 14 days) and document student activity logs in the portal.
          </div>
          <div className="rounded-lg bg-white p-3 border border-slate-200 shadow-2xs">
            <div className="font-semibold text-slate-800 mb-1">2. Industry Coordinator Liaison</div>
            Communicate with the company's designated on-site internship coordinator for progress verifications.
          </div>
          <div className="rounded-lg bg-white p-3 border border-slate-200 shadow-2xs">
            <div className="font-semibold text-slate-800 mb-1">3. Formal Evaluation (25%)</div>
            Submit the Faculty Supervisor Evaluation Form at the conclusion of the internship cycle.
          </div>
        </div>
      </Card>
    </div>
  )
}

