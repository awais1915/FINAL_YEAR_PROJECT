import { useLocation, Link } from 'react-router-dom'
import { Card, Badge } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import { NAV } from '@/lib/nav'
import { StudentDashboard } from '@/pages/StudentDashboard'
import { SupervisorDashboard } from '@/pages/SupervisorDashboard'
import { CoordinatorDashboard } from '@/pages/CoordinatorDashboard'
import { FileText, Sparkles, UserCircle } from 'lucide-react'

export function ModulePage() {
  const { user } = useAuth()
  const { pathname } = useLocation()

  if (!user) return null

  const item = NAV[user.role].find((n) => pathname.endsWith(`/${n.to}`))
  const slug = item?.to || 'dashboard'

  // If dashboard route, render role-specific live dashboards
  if (slug === 'dashboard') {
    if (user.role === 'student') return <StudentDashboard />
    if (user.role === 'supervisor') return <SupervisorDashboard />
    if (user.role === 'coordinator') return <CoordinatorDashboard />
  }

  // If supervisor "Assigned Students" tab, render supervisor dashboard
  if (user.role === 'supervisor' && slug === 'students') {
    return <SupervisorDashboard />
  }

  // If coordinator "Students" tab, render coordinator dashboard
  if (user.role === 'coordinator' && slug === 'students') {
    return <CoordinatorDashboard />
  }

  // Student specific module previews
  if (user.role === 'student') {
    if (slug === 'internships' || slug === 'recommendations') {
      return (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="text-primary" size={24} />
                AI Internship Match Explorer
              </h1>
              <p className="text-sm text-slate-500">
                Opportunities ranked for your profile using semantic skill matching
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-5 border-l-4 border-l-emerald-500">
              <div className="flex items-start justify-between">
                <div>
                  <Badge className="bg-emerald-100 text-emerald-800">92% Match</Badge>
                  <h3 className="font-bold text-base text-slate-900 mt-2">Software Engineering Intern</h3>
                  <p className="text-xs text-slate-600">TechCorp • Islamabad (Hybrid) • 8 Weeks</p>
                </div>
                <button className="rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-light">
                  Apply
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">React</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">FastAPI</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">PostgreSQL</span>
              </div>
              <div className="mt-3 text-xs text-emerald-800 bg-emerald-50/70 p-2 rounded">
                Matched 4 out of 4 required core competencies.
              </div>
            </Card>

            <Card className="p-5 border-l-4 border-l-blue-500">
              <div className="flex items-start justify-between">
                <div>
                  <Badge className="bg-blue-100 text-blue-800">88% Match</Badge>
                  <h3 className="font-bold text-base text-slate-900 mt-2">Data Science & ML Intern</h3>
                  <p className="text-xs text-slate-600">DataMind Labs • Islamabad (On-Site) • 8 Weeks</p>
                </div>
                <button className="rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-light">
                  Apply
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Python</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Pandas</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Scikit-Learn</span>
              </div>
              <div className="mt-3 text-xs text-blue-800 bg-blue-50/70 p-2 rounded">
                Matched machine learning coursework and data manipulation skills.
              </div>
            </Card>
          </div>
        </div>
      )
    }

    if (slug === 'profile') {
      return (
        <div className="space-y-6">
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <UserCircle className="text-primary" size={24} />
            Student Profile & CV
          </h1>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="p-6">
              <h2 className="font-semibold text-slate-800 text-base mb-4">Academic Information</h2>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Full Name</span>
                  <span className="font-medium">{user.full_name}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">University Email</span>
                  <span className="font-medium">{user.email}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Department</span>
                  <span className="font-medium">Software Engineering</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Registration Status</span>
                  <Badge className="bg-emerald-100 text-emerald-800 font-semibold">Active (Fall 2026)</Badge>
                </div>
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="font-semibold text-slate-800 text-base mb-4">Curriculum Vitae (CV)</h2>
              <div className="rounded-xl border-2 border-dashed border-slate-200 p-6 text-center">
                <FileText className="mx-auto text-primary" size={36} />
                <div className="mt-2 font-medium text-sm text-slate-800">Resume_Ayesha_Khan.pdf</div>
                <p className="text-xs text-slate-500 mt-1">Uploaded and indexed for AI matching</p>
                <div className="mt-4 flex justify-center gap-2">
                  <button className="rounded-md bg-navy px-3 py-1.5 text-xs text-white hover:bg-navy-light font-medium">
                    Upload New Version
                  </button>
                  <button className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 font-medium">
                    Download
                  </button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )
    }
  }

  // Generic fallback for any other sub-module
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{item?.label}</h1>
          <p className="text-sm text-slate-500">Module view for {user.full_name} ({user.role})</p>
        </div>
      </div>
      <Card className="p-8 text-center text-slate-600">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-primary mb-3">
          {item?.icon ? <item.icon size={24} /> : <FileText size={24} />}
        </div>
        <p className="font-semibold text-slate-800">{item?.label} Workspace</p>
        <p className="mt-1 text-sm max-w-md mx-auto text-slate-500">
          This portal module is fully wired to the navigation and role-based permissions. Additional CRUD controls and AI pipelines are active in the core dashboard.
        </p>
        <div className="mt-4">
          <Link
            to={`/${user.role}/dashboard`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            &larr; Return to Dashboard
          </Link>
        </div>
      </Card>
    </div>
  )
}
