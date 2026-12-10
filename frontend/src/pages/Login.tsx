import { ClipboardCheck, Eye, EyeOff, GraduationCap, UserSearch, type LucideIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { ApiError, type Role } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { ROLE_LABEL } from '@/lib/nav'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/primitives'
import { ThemeToggle } from '@/components/ThemeToggle'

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
  const { login, user, sessionExpired } = useAuth()
  const [role, setRole] = useState<Role | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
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

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-16">
      <img src="/login-bg.png" alt="" className="absolute inset-0 h-full w-full scale-105 object-cover blur-[2px]" />
      <div className="absolute inset-0 bg-black/60 dark:bg-black/75 transition-colors duration-200" />

      {/* Top Header with CUST logo and Theme Toggle */}
      <div className="absolute left-6 top-5 flex items-center gap-2 text-white">
        <img src="/cust-logo.png" alt="" className="h-9 w-9 rounded-full bg-white p-0.5" />
        <span className="text-xl font-semibold tracking-wide">CUST</span>
      </div>

      <div className="absolute right-6 top-5 z-20">
        <ThemeToggle className="bg-white/20 text-white border-white/30 backdrop-blur-md hover:bg-white/30 dark:bg-slate-800/80 dark:border-slate-700 dark:text-slate-100" />
      </div>

      <div className="relative w-full max-w-2xl">
        <img
          src="/cust-logo.png"
          alt="Capital University of Science & Technology logo"
          className="absolute left-1/2 top-0 z-10 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white p-1 shadow"
        />

        <div className="rounded-xl bg-white px-6 pb-8 pt-12 text-center shadow-2xl sm:px-10 dark:bg-slate-900 dark:border dark:border-slate-800 transition-colors duration-200">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Welcome to Internship System</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Please sign in with your university credentials.</p>

          {sessionExpired && (
            <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 border border-red-200 dark:bg-red-950/50 dark:border-red-900 dark:text-red-300">
              Your previous session has expired or was revoked. Please sign in again.
            </div>
          )}

          {/* Microsoft SSO Button */}
          <div className="mt-6">
            <button
              type="button"
              disabled
              title="Temporarily postponed until CUST IT credentials are provided"
              className="mx-auto flex h-11 w-full max-w-sm cursor-not-allowed items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-slate-50 text-sm font-semibold text-slate-700 shadow-xs opacity-80 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-300"
            >
              <MicrosoftLogo /> Login with Microsoft (SSO)
            </button>
          </div>

          <div className="my-6 flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span>Or select your role to login:</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          {/* Role Selection Cards */}
          <div className="grid gap-3 sm:grid-cols-3">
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
                className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-4 text-sm font-medium transition cursor-pointer ${
                  role === r
                    ? 'border-primary bg-primary/5 text-primary ring-2 ring-primary/20 shadow-xs dark:bg-primary/20 dark:text-blue-300 dark:ring-primary/40'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 shadow-2xs dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-700 dark:hover:bg-slate-800'
                }`}
              >
                <div
                  className={`rounded-full p-2.5 ${
                    role === r
                      ? 'bg-primary/10 text-primary dark:bg-primary/30 dark:text-blue-200'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon size={24} />
                </div>
                <span className="font-semibold text-xs sm:text-sm">{label}</span>
              </button>
            ))}
          </div>

          {/* Credentials Form */}
          {role && (
            <form onSubmit={submit} className="mx-auto mt-6 max-w-sm space-y-3 text-left">
              <div className="rounded-md bg-slate-100 p-2 text-center text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                Signing in as <strong>{ROLE_LABEL[role]}</strong>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Email Address</label>
                <Input
                  type="email"
                  data-label="Email address"
                  maxLength={255}
                  placeholder="name@cust.edu.pk"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    data-label="Password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 transition hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              {error && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-medium">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? 'Verifying credentials…' : `Sign in as ${ROLE_LABEL[role]}`}
              </Button>
            </form>
          )}

          {/* Trouble signing in / Demo credentials helper */}
          <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setHelp((h) => !h)}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-primary dark:hover:text-blue-400 transition underline cursor-pointer"
            >
              Trouble signing in?
            </button>
            {help && (
              <div className="mx-auto mt-3 max-w-md rounded-lg bg-slate-50 p-3 text-left text-xs text-slate-600 space-y-1 border border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700">
                <p className="font-semibold text-slate-800 dark:text-slate-100">Development Mode Credentials:</p>
                <p>• <strong>Student:</strong> student@internsync.demo / Student@123</p>
                <p>• <strong>Supervisor:</strong> supervisor@internsync.demo / Supervisor@123</p>
                <p>• <strong>Coordinator:</strong> coordinator@internsync.demo / Coordinator@123</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="relative mt-8 text-center text-xs text-white/80">
        Powered by CUST IT Services
      </p>
    </div>
  )
}
