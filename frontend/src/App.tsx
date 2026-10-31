import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '@/components/AppLayout'
import { NAV } from '@/lib/nav'
import type { Role } from '@/lib/api'
import { Login } from '@/pages/Login'
import { ModulePage } from '@/pages/ModulePage'

const ROLES: Role[] = ['student', 'coordinator', 'supervisor']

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
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
