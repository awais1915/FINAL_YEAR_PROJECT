import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  GraduationCap,
  Sparkles,
  UserCheck,
} from 'lucide-react'
import { Card, Badge } from '@/components/ui/primitives'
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

export function StudentDashboard() {
  const { user } = useAuth()
  const [data, setData] = useState<StudentMeResponse | null>(null)
  const [, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api<StudentMeResponse>('/api/student/me')
      .then(setData)
      .catch((err) => setError(err.message || 'Failed to load profile'))
      .finally(() => setLoading(false))
  }, [])

  const reg = data?.registrations?.[0]

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-navy via-navy-light to-primary p-6 text-white shadow-md">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-200">
                Active Session: {reg?.session || 'Fall 2026'}
              </span>
              <span className="inline-flex items-center rounded-full bg-blue-400/20 px-2.5 py-0.5 text-xs font-semibold text-blue-200">
                Department of Software Engineering
              </span>
            </div>
            <h1 className="text-2xl font-bold sm:text-3xl">Good morning, {user?.full_name || 'Student'}! 👋</h1>
            <p className="text-sm text-slate-200">
              Welcome to the CUST AI-Powered Internship Placement & Monitoring Portal. Here is your placement journey at a glance.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/student/internships"
              className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-navy shadow-sm transition hover:bg-slate-100"
            >
              <Sparkles size={16} className="text-primary" />
              Explore Matches
            </Link>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Student Profile</span>
            <div className="rounded-lg bg-blue-50 dark:bg-blue-950/60 p-2 text-primary dark:text-blue-400">
              <GraduationCap size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-bold text-slate-800 dark:text-slate-100">{reg?.reg_no || 'DEMO-0001'}</div>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Semester {reg?.semester || 7}</span>
              <span>•</span>
              <span>CGPA: <strong>{reg?.cgpa ? reg.cgpa.toFixed(2) : '3.65'}</strong></span>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Placement Stage</span>
            <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/60 p-2 text-emerald-600 dark:text-emerald-400">
              <Briefcase size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-center gap-2">
              <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 font-semibold capitalize">
                {reg?.stage?.replace('_', ' ') || 'Seeking Placement'}
              </Badge>
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Eligibility verified by Coordinator</div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Assigned Supervisor</span>
            <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950/60 p-2 text-indigo-600 dark:text-indigo-400">
              <UserCheck size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-base font-bold text-slate-800 dark:text-slate-100">{reg?.supervisor || 'Dr. Ahmed Raza'}</div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">CUST Faculty Member</div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Profile & CV</span>
            <div className="rounded-lg bg-purple-50 dark:bg-purple-950/60 p-2 text-purple-600 dark:text-purple-400">
              <FileText size={20} />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold text-slate-800 dark:text-slate-100">85%</span>
              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Ready for AI</span>
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">CV uploaded: Resume_Ayesha.pdf</div>
          </div>
        </Card>
      </div>

      {/* Main Grid: AI Recommendations & Progress Track */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left Column: AI Top Recommended Internships (2 cols on large screen) */}
        <div className="space-y-6 lg:col-span-2">
          <Card className="p-6">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold text-slate-800 dark:text-slate-100">
                  <Sparkles className="text-primary dark:text-blue-400" size={20} />
                  Top Recommended Internships
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ranked by AI matching your skills, courses, and department criteria
                </p>
              </div>
              <Link
                to="/student/internships"
                className="text-xs font-semibold text-primary dark:text-blue-400 hover:underline flex items-center gap-1"
              >
                View all (12) <ExternalLink size={12} />
              </Link>
            </div>

            <div className="mt-4 space-y-4">
              {/* Opportunity 1 */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 transition hover:border-primary/50 dark:hover:border-primary/50 hover:shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100">Software Engineering Intern</h3>
                      <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">92% Match</Badge>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">TechCorp Pakistan • Islamabad (Hybrid) • 6-8 Weeks</p>
                  </div>
                  <button className="self-start sm:self-auto rounded-md bg-navy dark:bg-primary px-3.5 py-1.5 text-xs font-medium text-white hover:bg-navy-light dark:hover:bg-primary-dark transition cursor-pointer">
                    Apply Now
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">React</span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">TypeScript</span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">FastAPI</span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">PostgreSQL</span>
                </div>
                <div className="mt-2.5 rounded bg-emerald-50/60 dark:bg-emerald-950/40 p-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2 border border-emerald-100 dark:border-emerald-900/50">
                  <CheckCircle2 size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span><strong>AI Explanation:</strong> Strong match with your BSSE coursework (SE312, CS201) and web development projects.</span>
                </div>
              </div>

              {/* Opportunity 2 */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 transition hover:border-primary/50 dark:hover:border-primary/50 hover:shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-slate-900 dark:text-slate-100">Data Science & ML Intern</h3>
                      <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">88% Match</Badge>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">DataMind Labs • Islamabad (On-Site) • 8 Weeks</p>
                  </div>
                  <button className="self-start sm:self-auto rounded-md bg-navy dark:bg-primary px-3.5 py-1.5 text-xs font-medium text-white hover:bg-navy-light dark:hover:bg-primary-dark transition cursor-pointer">
                    Apply Now
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">Python</span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">Scikit-Learn</span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">Pandas</span>
                </div>
                <div className="mt-2.5 rounded bg-blue-50/60 dark:bg-blue-950/40 p-2 text-xs text-blue-800 dark:text-blue-300 flex items-center gap-2 border border-blue-100 dark:border-blue-900/50">
                  <CheckCircle2 size={14} className="shrink-0 text-blue-600 dark:text-blue-400" />
                  <span><strong>AI Explanation:</strong> Matches machine learning elective and Python proficiency identified in your CV.</span>
                </div>
              </div>
            </div>
          </Card>

          {/* CUST Internship Policy Checklist */}
          <Card className="p-6">
            <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">CUST Official Policy Requirements</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Mandatory milestones for degree completion (CUST Internship Policy 2026)</p>
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3">
                <div className="flex items-center gap-3">
                  <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">Academic Eligibility Verification</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">60+ Credit Hours & CGPA &ge; 2.00 completed</div>
                  </div>
                </div>
                <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">Verified</Badge>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3">
                <div className="flex items-center gap-3">
                  <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">Faculty Supervisor Assignment</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Assigned to: {reg?.supervisor || 'Dr. Ahmed Raza'}</div>
                  </div>
                </div>
                <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">Assigned</Badge>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3">
                <div className="flex items-center gap-3">
                  <Clock size={18} className="text-amber-500 dark:text-amber-400" />
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">Internship Offer Letter & Placement Verification</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Minimum 6–8 weeks (240–300 hours) formal placement</div>
                  </div>
                </div>
                <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">Pending Offer</Badge>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3">
                <div className="flex items-center gap-3">
                  <Clock size={18} className="text-slate-400 dark:text-slate-500" />
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">Bi-Weekly Logs & Final Evaluation</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">On-Site (40%), Viva (30%), Faculty (25%), Logs (5%)</div>
                  </div>
                </div>
                <Badge className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">Upcoming</Badge>
              </div>
            </div>
          </Card>
        </div>

        {/* Right Column: Upcoming Meetings, Notifications, Quick Actions */}
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
              <Calendar size={18} className="text-primary dark:text-blue-400" />
              Upcoming Meetings
            </h2>
            <div className="mt-3 space-y-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/50 dark:bg-slate-800/30">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">Bi-Weekly Review Meeting</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">With Dr. Ahmed Raza (Supervisor)</div>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-primary dark:text-blue-400 font-medium">
                  <Clock size={14} />
                  <span>Thursday, 10:00 AM • Faculty Office</span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/50 dark:bg-slate-800/30">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">CUST Career Guidance Session</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">By Dept. Internship Coordinator</div>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 font-medium">
                  <Clock size={14} />
                  <span>Monday, 02:00 PM • Aud-A</span>
                </div>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Quick Actions</h2>
            <div className="mt-3 space-y-2">
              <Link
                to="/student/profile"
                className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-primary dark:hover:border-primary hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
              >
                <span>Update Profile & Skills</span>
                <span className="text-primary dark:text-blue-400">&rarr;</span>
              </Link>
              <Link
                to="/student/self-found"
                className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-primary dark:hover:border-primary hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
              >
                <span>Submit Self-Found Offer</span>
                <span className="text-primary dark:text-blue-400">&rarr;</span>
              </Link>
              <Link
                to="/student/resources"
                className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-primary dark:hover:border-primary hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
              >
                <span>Download Internship Log Template</span>
                <span className="text-primary dark:text-blue-400">&rarr;</span>
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
