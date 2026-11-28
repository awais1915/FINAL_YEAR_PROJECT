import { lazy, Suspense, type ReactElement } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '@/components/AppLayout'
import { NAV } from '@/lib/nav'
import type { Role } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { Login } from '@/pages/Login'
import { ModulePage } from '@/pages/ModulePage'

const ROLES: Role[] = ['student', 'coordinator', 'supervisor']
// The meeting room (and the LiveKit client) is loaded only when someone opens a meeting, keeping the main bundle small.
const MeetingRoomPage = lazy(() => import('@/pages/MeetingRoom'))

/** Meeting rooms are for supervisors and students only; the Coordinator has no student-meeting module. */
function MeetingRoute(): ReactElement {
  const { user, loading } = useAuth()
  if (loading) return <div className="flex min-h-screen items-center justify-center bg-[#080b14] text-sm text-slate-400">Loading…</div>
  if (!user) return <Navigate to="/" replace />
  if (user.role === 'coordinator') return <Navigate to="/coordinator/dashboard" replace />
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-[#080b14] text-sm text-slate-400">Opening meeting…</div>}>
      <MeetingRoomPage />
    </Suspense>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Login />} />
      {ROLES.map((role) => (
        <Route key={role} path={`/${role}`} element={<AppLayout role={role} />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          {NAV[role].map((n) => (
            <Route key={n.to} path={n.to} element={<ModulePage />} />
          ))}
        </Route>
      ))}
      <Route path="/meet/:id" element={<MeetingRoute />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
