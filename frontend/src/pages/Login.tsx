import { ClipboardCheck, GraduationCap, Sparkles, UserSearch, type LucideIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { ApiError, type Role } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { ROLE_LABEL } from '@/lib/nav'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/primitives'

const ROLES: { role: Role; label: string; icon: LucideIcon; email: string; pass: string }[] = [
  { role: 'student', label: 'Student', icon: GraduationCap, email: 'student@internsync.demo', pass: 'Student@123' },
  { role: 'coordinator', label: 'Internship Coordinator', icon: ClipboardCheck, email: 'coordinator@internsync.demo', pass: 'Coordinator@123' },
  { role: 'supervisor', label: 'Faculty Supervisor', icon: UserSearch, email: 'supervisor@internsync.demo', pass: 'Supervisor@123' },
]

function MicrosoftLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  )
}

export function Login() {
  const { login, demoLogin, user, sessionExpired } = useAuth()
  const [role, setRole] = useState<Role | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [help, setHelp] = useState(false)

  if (user) return <Navigate to={`/${user.role}/dashboard`} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!role) return
    setBusy(true)
    setError('')
    try {
      await login(email, password, role)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cannot reach the server')
    } finally {
      setBusy(false)
    }
  }

  async function handleQuickDemo(r: Role) {
    setBusy(true)
    setError('')
    try {
      await demoLogin(r)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Demo login failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-16">
      <img src="/login-bg.png" alt="" className="absolute inset-0 h-full w-full scale-105 object-cover blur-[2px]" />
      <div className="absolute inset-0 bg-black/60" />

      {/* CUST Top Header */}
      <div className="absolute left-6 top-5 flex items-center gap-2 text-white">
        <img src="/cust-logo.png" alt="" className="h-9 w-9 rounded-full bg-white p-0.5" />
        <span className="text-xl font-semibold tracking-wide">CUST</span>
      </div>

      <div className="relative w-full max-w-3xl">
        <img
          src="/cust-logo.png"
          alt="Capital University of Science & Technology logo"
          className="absolute left-1/2 top-0 z-10 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white p-1 shadow"
        />

        <div className="rounded-xl bg-white px-6 pb-8 pt-12 text-center shadow-2xl sm:px-10">
          {/* Demo Mode Badge */}
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
            <Sparkles size={14} className="text-amber-600" /> DEMO AUTHENTICATION MODE
          </div>

          <h1 className="mt-3 text-2xl font-bold text-slate-900">Internship Placement System</h1>
          <p className="mt-1 text-sm text-slate-600">Department of Software Engineering, CUST</p>

          {sessionExpired && (
            <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 border border-red-200">
              Your previous session has expired or was revoked. Please sign in again.
            </div>
          )}

          {/* Quick Demo Sign In Section */}
          <div className="mt-6 rounded-lg border border-indigo-100 bg-indigo-50/60 p-4 text-left">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                1-Click Quick Demo Sign In
              </span>
              <span className="text-[11px] text-indigo-700">Instant role access</span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              {ROLES.map(({ role: r, label, icon: Icon, email: em }) => (
                <button
                  key={r}
                  type="button"
                  disabled={busy}
                  onClick={() => handleQuickDemo(r)}
                  className="flex flex-col items-center gap-1.5 rounded-md border border-indigo-200 bg-white p-2.5 text-center transition hover:border-indigo-400 hover:bg-indigo-50/50 hover:shadow-sm disabled:opacity-50"
                >
                  <Icon size={20} className="text-indigo-600" />
                  <span className="text-xs font-semibold text-slate-800">{label}</span>
                  <span className="text-[10px] text-slate-500 font-mono truncate max-w-[160px]">{em}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="my-6 flex items-center gap-3 text-xs text-slate-400">
            <div className="h-px flex-1 bg-slate-200" /> Or sign in with credentials <div className="h-px flex-1 bg-slate-200" />
          </div>

          {/* Microsoft SSO (Postponed) */}
          <button
            type="button"
            disabled
            title="Temporarily postponed until CUST IT credentials are provided"
            className="mx-auto flex h-10 w-full max-w-sm cursor-not-allowed items-center justify-center gap-2.5 rounded-md border border-slate-300 bg-slate-50 text-sm font-medium text-slate-600 opacity-75 shadow-sm"
          >
            <MicrosoftLogo /> Login with Microsoft (SSO)
          </button>
          <p className="mt-1 text-[11px] text-slate-500">
            (Temporarily postponed for dev review; will be enabled upon CUST IT config)
          </p>

          {/* Role selection for manual login */}
          <div className="mt-6">
            <h2 className="text-sm font-semibold text-slate-800">Select Role for Manual Password Sign In:</h2>
            <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
              {ROLES.map(({ role: r, label, icon: Icon, email: em, pass: pw }) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRole(r)
                    setEmail(em)
                    setPassword(pw)
                    setError('')
                  }}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border p-3 text-sm font-medium transition ${
                    role === r
                      ? 'border-primary bg-primary/5 text-primary ring-2 ring-primary/20'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Icon size={22} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Form */}
          {role && (
            <form onSubmit={submit} className="mx-auto mt-5 max-w-sm space-y-3 text-left animate-in fade-in">
              <div className="rounded-md bg-slate-100 p-2 text-center text-xs text-slate-600">
                Signing in as <strong>{ROLE_LABEL[role]}</strong>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700">Email Address</label>
                <Input
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700">Password</label>
                <Input
                  type="password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              {error && (
                <p role="alert" className="text-xs text-error font-medium">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? 'Verifying credentials…' : `Sign in as ${ROLE_LABEL[role]}`}
              </Button>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setHelp((h) => !h)}
              className="text-xs text-slate-500 underline hover:text-primary"
            >
              Need help or credentials details?
            </button>
            {help && (
              <div className="mx-auto mt-2 max-w-md rounded-lg bg-slate-50 p-3 text-left text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-800">Seeded Demo Credentials:</p>
                <p>• <strong>Student:</strong> student@internsync.demo / Student@123</p>
                <p>• <strong>Supervisor:</strong> supervisor@internsync.demo / Supervisor@123</p>
                <p>• <strong>Coordinator:</strong> coordinator@internsync.demo / Coordinator@123</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="relative mt-8 text-center text-xs text-white/80">
        AI-Powered Internship Placement and Monitoring System • CUST SE Dept
      </p>
    </div>
  )
}
