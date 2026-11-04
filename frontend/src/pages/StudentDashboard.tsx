import { useEffect, useState } from 'react'
import {
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  UserCheck,
} from 'lucide-react'
import { Card, Badge, Input } from '@/components/ui/primitives'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'

interface StudentRegistration {
  registration_id: number
  name: string
  reg_no: string
  department: string
  semester: number
  cgpa: number | null
  stage: string
  supervisor: string | null
  session: string | null
}

interface StudentMeResponse {
  name: string
  email: string
  registrations: StudentRegistration[]
}

interface WeeklyLog {
  id: number
  week: number
  dates: string
  hours: number
  summary: string
  supervisorFeedback: string
  status: 'Approved' | 'In Review' | 'Submitted' | 'Overdue' | 'Upcoming'
}

const INITIAL_LOGS: WeeklyLog[] = [
  {
    id: 1,
    week: 1,
    dates: 'Jun 15 – Jun 20, 2026',
    hours: 38,
    summary: 'Onboarding, environment setup, Docker containerization, PostgreSQL architecture review.',
    supervisorFeedback: 'Satisfactory initial setup. Clear understanding of system scope.',
    status: 'Approved',
  },
  {
    id: 2,
    week: 2,
    dates: 'Jun 22 – Jun 27, 2026',
    hours: 40,
    summary: 'Developed RESTful endpoints with FastAPI, implemented JWT RBAC authorization rules.',
    supervisorFeedback: 'Clean endpoint structure. Ensure test coverage meets project baseline.',
    status: 'Approved',
  },
  {
    id: 3,
    week: 3,
    dates: 'Jun 29 – Jul 04, 2026',
    hours: 39,
    summary: 'Integrated frontend React components with TypeScript, managed global authentication state.',
    supervisorFeedback: 'Approved on-time. Good adherence to UI design specifications.',
    status: 'Approved',
  },
  {
    id: 4,
    week: 4,
    dates: 'Jul 06 – Jul 11, 2026',
    hours: 40,
    summary: 'Prepared mid-term presentation slide deck, database indexing, and query optimizations.',
    supervisorFeedback: 'Under faculty review. Scheduled for Thursday evaluation.',
    status: 'In Review',
  },
  {
    id: 5,
    week: 5,
    dates: 'Jul 13 – Jul 18, 2026',
    hours: 32,
    summary: 'Implemented recommendation pipeline draft and student profile document parsing.',
    supervisorFeedback: 'Awaiting faculty review after bi-weekly meeting.',
    status: 'Submitted',
  },
  {
    id: 6,
    week: 6,
    dates: 'Jul 20 – Jul 25, 2026',
    hours: 0,
    summary: 'Scheduled for upcoming work cycle.',
    supervisorFeedback: 'Due in 4 days.',
    status: 'Upcoming',
  },
]

export function StudentDashboard() {
  const { user } = useAuth()
  const [data, setData] = useState<StudentMeResponse | null>(null)
  const [logs, setLogs] = useState<WeeklyLog[]>(INITIAL_LOGS)
  const [filter, setFilter] = useState<'all' | 'Approved' | 'In Review' | 'Submitted'>('all')
  const [search, setSearch] = useState('')
  const [newLogModal, setNewLogModal] = useState(false)
  const [newLogSummary, setNewLogSummary] = useState('')
  const [newLogHours, setNewLogHours] = useState('36')

  useEffect(() => {
    api<StudentMeResponse>('/api/student/me')
      .then(setData)
      .catch((err) => console.error('Student me error:', err))
  }, [])

  const reg = data?.registrations?.[0]
  // Fallbacks prioritize real user data, or defaults matching CUST SE
  const studentName = user?.full_name || reg?.name || 'Muhammad Awais Ali'
  const studentReg = reg?.reg_no || 'BSE233063'
  const semester = reg?.semester || 7
  const cgpa = reg?.cgpa ? reg.cgpa.toFixed(2) : '3.65'
  const supervisorName = reg?.supervisor || 'Dr. Ahmed Raza'

  const filteredLogs = logs.filter((log) => {
    const matchesFilter = filter === 'all' || log.status === filter
    const matchesSearch =
      log.summary.toLowerCase().includes(search.toLowerCase()) ||
      log.supervisorFeedback.toLowerCase().includes(search.toLowerCase())
    return matchesFilter && matchesSearch
  })

  const totalLoggedHours = logs.reduce((acc, curr) => acc + curr.hours, 0)
  const targetHours = 240
  const progressPercent = Math.min(100, Math.round((totalLoggedHours / targetHours) * 100))

  const handleAddLog = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newLogSummary.trim()) return
    const nextWeek = logs.length + 1
    const newEntry: WeeklyLog = {
      id: Date.now(),
      week: nextWeek,
      dates: 'Current Work Week',
      hours: Number(newLogHours) || 35,
      summary: newLogSummary,
      supervisorFeedback: 'Awaiting faculty review',
      status: 'Submitted',
    }
    setLogs([newEntry, ...logs])
    setNewLogSummary('')
    setNewLogModal(false)
  }

  return (
    <div className="space-y-6">
      {/* 1. Header & Welcome Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-primary p-6 text-white shadow-sm sm:p-8">
        <div className="relative z-10 flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300 backdrop-blur-xs">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Active Registration • Fall 2026
              </span>
              <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/90 backdrop-blur-xs">
                CUST Software Engineering
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Welcome back, {studentName}! 👋
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
              Registration No: <strong className="text-white">{studentReg}</strong> • BS Software Engineering (Semester {semester}) • CGPA: <strong className="text-white">{cgpa}</strong>
            </p>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => setNewLogModal(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-primary-dark cursor-pointer active:scale-98"
            >
              <Plus size={16} />
              <span>Log Activity Hours</span>
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/20 cursor-pointer"
            >
              <Download size={15} />
              <span>Export Record</span>
            </button>
          </div>
        </div>

        {/* Subtle decorative circles */}
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-primary/20 blur-3xl" />
        <div className="pointer-events-none absolute right-48 -bottom-16 h-48 w-48 rounded-full bg-blue-400/10 blur-2xl" />
      </div>

      {/* 2. Top 3 Primary Cards Grid: Internship Status | Academic Progress | Supervision & Team */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Card A: Internship Status Card */}
        <Card className="flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="rounded-xl bg-blue-50 dark:bg-blue-950/60 p-2 text-primary dark:text-blue-400">
                  <Briefcase size={18} />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Internship Status
                </span>
              </div>
              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60">
                <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Active Placement
              </Badge>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Organization / Employer</div>
                <div className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 mt-0.5">
                  <Building2 size={16} className="text-primary" />
                  <span>TechCorp Solutions</span>
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Assigned Role</div>
                <div className="text-sm font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                  Full-Stack Software Engineering Intern
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5 border border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <MapPin size={13} className="text-primary" />
                    <span>Location</span>
                  </div>
                  <div className="mt-1 font-semibold text-slate-800 dark:text-slate-200">
                    Islamabad (Hybrid)
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5 border border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <Clock size={13} className="text-primary" />
                    <span>Duration</span>
                  </div>
                  <div className="mt-1 font-semibold text-slate-800 dark:text-slate-200">
                    8 Weeks (240 Hrs)
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Offer Letter Status:</span>
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={13} /> Verified by Coordinator
            </span>
          </div>
        </Card>

        {/* Card B: Academic Progress Card */}
        <Card className="flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/60 p-2 text-indigo-600 dark:text-indigo-400">
                  <GraduationCap size={18} />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Academic Progress
                </span>
              </div>
              <Badge className="bg-blue-50 text-blue-700 border border-blue-200/60 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60">
                3 Credit Hours
              </Badge>
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Registered Course</div>
                  <div className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                    Internship (SE4823)
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Section</div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                    SE-7A
                  </div>
                </div>
              </div>

              {/* Degree Credits Completed */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 border border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Total Credits Completed</span>
                  <span className="font-bold text-slate-900 dark:text-white">102 / 134 Cr. Hrs</span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: '76.1%' }} />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Requirement: Min 60 Cr. Hrs</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">✓ Completed</span>
                </div>
              </div>

              <div className="rounded-xl bg-emerald-50/60 dark:bg-emerald-950/40 p-2.5 border border-emerald-100 dark:border-emerald-900/50 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>Eligibility verified & approved by SE Departmental Committee.</span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Grading System:</span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">Pass / Fail (Min 50%)</span>
          </div>
        </Card>

        {/* Card C: Supervision & Team Card */}
        <Card className="flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="rounded-xl bg-purple-50 dark:bg-purple-950/60 p-2 text-purple-600 dark:text-purple-400">
                  <UserCheck size={18} />
                </div>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Supervision Team
                </span>
              </div>
              <Badge className="bg-purple-50 text-purple-700 border border-purple-200/60 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/60">
                2 Assigned
              </Badge>
            </div>

            <div className="mt-4 space-y-3">
              {/* University Supervisor */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 border border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-primary dark:text-blue-400">
                    Faculty Supervisor (CUST)
                  </span>
                  <span className="text-[10px] text-slate-400">Bi-weekly review</span>
                </div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white text-sm">
                  {supervisorName}
                </div>
                <div className="mt-1.5 flex flex-col gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <div className="flex items-center gap-1.5">
                    <Mail size={12} className="text-slate-400" />
                    <span>ahmed.raza@cust.edu.pk</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Phone size={12} className="text-slate-400" />
                    <span>+92 (51) 111-555-666 Ext. 312</span>
                  </div>
                </div>
              </div>

              {/* Company Supervisor */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 border border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Company Supervisor (TechCorp)
                  </span>
                  <span className="text-[10px] text-slate-400">On-site Mentor</span>
                </div>
                <div className="mt-1 font-bold text-slate-900 dark:text-white text-sm">
                  Engr. Hamza Tariq
                </div>
                <div className="mt-1.5 flex flex-col gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <div className="flex items-center gap-1.5">
                    <Mail size={12} className="text-slate-400" />
                    <span>hamza.tariq@techcorp.pk</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Phone size={12} className="text-slate-400" />
                    <span>+92 (300) 555-4321</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Next Review Meeting:</span>
            <span className="font-semibold text-primary dark:text-blue-400">Thursday, 10:00 AM</span>
          </div>
        </Card>
      </div>

      {/* 3. Internship Timeline / Progress Tracker */}
      <Card className="p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="text-primary" size={18} />
              Internship Milestone & Progress Timeline
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Official timeline milestones per CUST Faculty Supervisor Handbook & Internship Policy
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Hours Logged: <strong className="text-slate-900 dark:text-white">{totalLoggedHours}</strong> / {targetHours} hrs ({progressPercent}%)
            </div>
          </div>
        </div>

        {/* Visual Step-by-Step Tracker */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-4 gap-4 relative">
          {/* Milestone 1 */}
          <div className="relative rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20">
            <div className="flex items-center justify-between">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white text-xs font-bold shadow-xs">
                ✓
              </span>
              <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                Completed
              </span>
            </div>
            <div className="mt-3 font-bold text-sm text-slate-900 dark:text-white">
              1. Start Date & Placement
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              June 15, 2026
            </div>
            <div className="mt-2 text-[11px] text-slate-600 dark:text-slate-300">
              Registration verified, offer letter validated by coordinator.
            </div>
          </div>

          {/* Milestone 2 */}
          <div className="relative rounded-xl border border-primary/40 bg-blue-50/40 p-4 dark:border-primary/40 dark:bg-blue-950/20">
            <div className="flex items-center justify-between">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary text-white text-xs font-bold shadow-xs animate-pulse">
                2
              </span>
              <span className="rounded-md bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-900/60 dark:text-blue-300">
                In Review
              </span>
            </div>
            <div className="mt-3 font-bold text-sm text-slate-900 dark:text-white">
              2. Mid-Term Evaluation
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              July 10, 2026 (Week 4)
            </div>
            <div className="mt-2 text-[11px] text-slate-600 dark:text-slate-300">
              Supervisor review of 4 bi-weekly activity logs and industry feedback.
            </div>
          </div>

          {/* Milestone 3 */}
          <div className="relative rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/40">
            <div className="flex items-center justify-between">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-300 text-slate-700 dark:bg-slate-700 dark:text-slate-300 text-xs font-bold">
                3
              </span>
              <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-400">
                Scheduled
              </span>
            </div>
            <div className="mt-3 font-bold text-sm text-slate-900 dark:text-white">
              3. Final Presentation & Viva
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              August 05, 2026
            </div>
            <div className="mt-2 text-[11px] text-slate-600 dark:text-slate-400">
              30% weightage: Defense before the departmental examination committee.
            </div>
          </div>

          {/* Milestone 4 */}
          <div className="relative rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/40">
            <div className="flex items-center justify-between">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-300 text-slate-700 dark:bg-slate-700 dark:text-slate-300 text-xs font-bold">
                4
              </span>
              <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-400">
                Upcoming
              </span>
            </div>
            <div className="mt-3 font-bold text-sm text-slate-900 dark:text-white">
              4. End Date & Final Grade
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              August 15, 2026
            </div>
            <div className="mt-2 text-[11px] text-slate-600 dark:text-slate-400">
              Compilation of final marks (On-site 40%, Viva 30%, Faculty 25%, Logs 5%).
            </div>
          </div>
        </div>
      </Card>

      {/* 4. Quick Actions & Weekly Activity Logs Table */}
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileCheck2 className="text-primary" size={18} />
              Weekly Activity Logs & Progress Records
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Mandatory weekly documentation of tasks, hours, and supervisory feedback
            </p>
          </div>

          {/* Filter Pills & Add Button */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-44">
              <Search className="absolute left-2.5 top-2.5 text-slate-400" size={13} />
              <Input
                placeholder="Search logs..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-7 text-xs h-8 rounded-lg"
              />
            </div>

            <div className="flex items-center rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1 text-xs font-semibold">
              <button
                onClick={() => setFilter('all')}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  filter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                All Logs ({logs.length})
              </button>
              <button
                onClick={() => setFilter('Approved')}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  filter === 'Approved'
                    ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-700 dark:text-emerald-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                Approved
              </button>
              <button
                onClick={() => setFilter('In Review')}
                className={`rounded-lg px-2.5 py-1 transition cursor-pointer ${
                  filter === 'In Review'
                    ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                In Review
              </button>
            </div>

            <button
              onClick={() => setNewLogModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-primary-dark cursor-pointer"
            >
              <Plus size={14} />
              <span>Log Week</span>
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                <th className="py-3 px-3">Week</th>
                <th className="py-3 px-3">Dates</th>
                <th className="py-3 px-3">Logged</th>
                <th className="py-3 px-3">Work Summary & Key Deliverables</th>
                <th className="py-3 px-3">Faculty Review Feedback</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredLogs.map((log) => (
                <tr
                  key={log.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition group"
                >
                  <td className="py-3.5 px-3 font-bold text-slate-900 dark:text-white">
                    Week {log.week}
                  </td>
                  <td className="py-3.5 px-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {log.dates}
                  </td>
                  <td className="py-3.5 px-3 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {log.hours > 0 ? `${log.hours} hrs` : '—'}
                  </td>
                  <td className="py-3.5 px-3 text-xs text-slate-700 dark:text-slate-300 max-w-xs sm:max-w-md">
                    {log.summary}
                  </td>
                  <td className="py-3.5 px-3 text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                    {log.supervisorFeedback}
                  </td>
                  <td className="py-3.5 px-3 whitespace-nowrap">
                    {log.status === 'Approved' && (
                      <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60">
                        Approved
                      </Badge>
                    )}
                    {log.status === 'In Review' && (
                      <Badge className="bg-blue-50 text-blue-700 border border-blue-200/60 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60">
                        In Review
                      </Badge>
                    )}
                    {log.status === 'Submitted' && (
                      <Badge className="bg-amber-50 text-amber-700 border border-amber-200/60 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60">
                        Submitted
                      </Badge>
                    )}
                    {log.status === 'Upcoming' && (
                      <Badge className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        Upcoming
                      </Badge>
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right whitespace-nowrap">
                    <button
                      className="rounded-lg border border-slate-200/80 px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-primary hover:text-primary dark:border-slate-700 dark:text-slate-300 dark:hover:border-primary dark:hover:text-blue-400 transition cursor-pointer"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Table Footer / Summary */}
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div>
            Showing <strong>{filteredLogs.length}</strong> of <strong>{logs.length}</strong> weekly records
          </div>
          <div className="flex items-center gap-4">
            <span>
              CUST Weightage: <strong>40%</strong> On-Site • <strong>30%</strong> Report/Viva • <strong>25%</strong> Faculty • <strong>5%</strong> Logs
            </span>
          </div>
        </div>
      </Card>

      {/* Modal for Logging New Activity */}
      {newLogModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Submit Weekly Activity Log
              </h3>
              <button
                onClick={() => setNewLogModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddLog} className="mt-4 space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Hours Worked This Week
                </label>
                <Input
                  type="number"
                  min="1"
                  max="50"
                  value={newLogHours}
                  onChange={(e) => setNewLogHours(e.target.value)}
                  className="mt-1"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Work Summary & Key Deliverables
                </label>
                <textarea
                  rows={4}
                  value={newLogSummary}
                  onChange={(e) => setNewLogSummary(e.target.value)}
                  placeholder="Detail the technical tasks completed, tools utilized, and problem-solving steps..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs text-slate-800 outline-none transition focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewLogModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-dark shadow-xs cursor-pointer"
                >
                  Submit for Faculty Review
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
