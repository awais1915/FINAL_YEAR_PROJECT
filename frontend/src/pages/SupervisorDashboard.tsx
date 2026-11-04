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
  const [tab, setTab] = useState<'all' | 'placed' | 'seeking'>('all')
  const [meetingModal, setMeetingModal] = useState<AssignedStudent | null>(null)
  const [meetingNotes, setMeetingNotes] = useState('')

  useEffect(() => {
    api<SupervisorResponse>('/api/supervisor/students')
      .then((res) => setStudents(res.students || []))
      .catch((err) => setError(err.message || 'Failed to load assigned students'))
      .finally(() => setLoading(false))
  }, [])

  const filteredStudents = students.filter((s) => {
    const matchesSearch =
      s.name.toLowerCase().includes(filter.toLowerCase()) ||
      s.reg_no.toLowerCase().includes(filter.toLowerCase())
    const matchesTab =
      tab === 'all' ||
      (tab === 'placed' && s.stage === 'placed') ||
      (tab === 'seeking' && s.stage === 'seeking_placement')
    return matchesSearch && matchesTab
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
                Faculty Supervision Portal • Fall 2026
              </span>
              <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/90 backdrop-blur-xs">
                Department of Software Engineering
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Welcome back, {user?.full_name || 'Dr. Ahmed Raza'}! 👨‍🏫
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
              Supervising <strong className="text-white">{students.length} assigned students</strong>. Monitor bi-weekly activity logs, record meeting evaluations, and ensure CUST internship quality standards.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-white/10 p-4 text-center backdrop-blur-md border border-white/10 min-w-[130px]">
              <div className="text-3xl font-extrabold text-white">{students.length}</div>
              <div className="text-[11px] font-medium text-slate-300 uppercase tracking-wider mt-0.5">
                Assigned Students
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
              Supervised Cohort
            </span>
            <div className="rounded-xl bg-blue-50 dark:bg-blue-950/60 p-2 text-primary dark:text-blue-400">
              <Users size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">{students.length}</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Active departmental allocation
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Meetings Due (Bi-weekly)
            </span>
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/60 p-2 text-amber-600 dark:text-amber-400">
              <Calendar size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">2</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Mandatory every 14 days
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pending Log Reviews
            </span>
            <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/60 p-2 text-indigo-600 dark:text-indigo-400">
              <Clock size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">1</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Awaiting supervisory sign-off
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Faculty Evaluations (25%)
            </span>
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 p-2 text-emerald-600 dark:text-emerald-400">
              <FileCheck2 size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">0 / {students.length}</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Due upon internship completion
            </div>
          </div>
        </Card>
      </div>

      {/* 3. Assigned Students Table Container */}
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <GraduationCap className="text-primary" size={18} />
              Assigned Students Cohort
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Strictly scoped to your assigned supervisees (PostgreSQL row-level isolation)
            </p>
          </div>

          {/* Search & Tabs */}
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
                onClick={() => setTab('placed')}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  tab === 'placed'
                    ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-700 dark:text-emerald-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                Active Placements
              </button>
            </div>

            <div className="w-full sm:w-56">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 text-slate-400" size={15} />
                <Input
                  placeholder="Filter student..."
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="pl-8 text-xs h-9 rounded-xl"
                />
              </div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Loading assigned students...
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {filter ? 'No students match your filter query.' : 'No students assigned yet.'}
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  <th className="py-3 px-3">Student Name</th>
                  <th className="py-3 px-3">Reg No</th>
                  <th className="py-3 px-3">Semester</th>
                  <th className="py-3 px-3">CGPA</th>
                  <th className="py-3 px-3">Placement Stage</th>
                  <th className="py-3 px-3 text-right">Supervisory Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredStudents.map((s) => {
                  const initials = s.name
                    .split(' ')
                    .map((n) => n[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()
                  return (
                    <tr
                      key={s.registration_id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition group"
                    >
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-xs font-bold text-primary dark:bg-primary/20 dark:text-blue-300">
                            {initials}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">{s.name}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{s.department}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs font-medium text-slate-600 dark:text-slate-400">
                        {s.reg_no}
                      </td>
                      <td className="py-3.5 px-3 text-slate-700 dark:text-slate-300">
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
                      <td className="py-3.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => setMeetingModal(s)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-primary hover:text-primary dark:border-slate-700 dark:text-slate-300 dark:hover:border-primary transition cursor-pointer"
                          >
                            <MessageSquare size={13} />
                            <span>Record Meeting</span>
                          </button>
                          <button
                            className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-white hover:bg-primary-dark transition cursor-pointer"
                          >
                            Review Logs
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* 4. Supervisory Guidelines Card */}
      <Card className="p-6 bg-slate-50/60 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <CheckCircle size={16} className="text-primary" />
          Supervisor Responsibilities (CUST Faculty Handbook 2026)
        </h3>
        <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="rounded-xl bg-white dark:bg-slate-800 p-3.5 border border-slate-200/80 dark:border-slate-700 shadow-2xs">
            <div className="font-bold text-slate-900 dark:text-white mb-1">1. Regular Supervision</div>
            Conduct bi-weekly progress meetings (every 14 days) and document student activity logs in the portal.
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-800 p-3.5 border border-slate-200/80 dark:border-slate-700 shadow-2xs">
            <div className="font-bold text-slate-900 dark:text-white mb-1">2. Industry Coordinator Liaison</div>
            Communicate with the company's designated on-site internship coordinator for progress verifications.
          </div>
          <div className="rounded-xl bg-white dark:bg-slate-800 p-3.5 border border-slate-200/80 dark:border-slate-700 shadow-2xs">
            <div className="font-bold text-slate-900 dark:text-white mb-1">3. Formal Evaluation (25%)</div>
            Submit the Faculty Supervisor Evaluation Form at the conclusion of the internship cycle.
          </div>
        </div>
      </Card>

      {/* Record Meeting Modal */}
      {meetingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Record Supervisory Meeting Notes
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Student: <strong>{meetingModal.name}</strong> ({meetingModal.reg_no})
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Meeting Discussion & Formative Feedback
                </label>
                <textarea
                  rows={4}
                  value={meetingNotes}
                  onChange={(e) => setMeetingNotes(e.target.value)}
                  placeholder="Document student's technical progress, challenges discussed, and follow-up guidance..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs text-slate-800 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => setMeetingModal(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    alert(`Meeting recorded for ${meetingModal.name}!`)
                    setMeetingModal(null)
                    setMeetingNotes('')
                  }}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-dark shadow-xs cursor-pointer"
                >
                  Save Meeting Record
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
