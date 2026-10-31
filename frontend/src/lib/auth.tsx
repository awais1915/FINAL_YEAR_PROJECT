import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, SESSION_EXPIRED_EVENT, tokenStore, type Role, type User } from '@/lib/api'

interface AuthState {
  user: User | null
  loading: boolean
  sessionExpired: boolean
  login: (email: string, password: string, role: Role) => Promise<User>
  demoLogin: (role: Role) => Promise<User>
  logout: () => void
}

const AuthContext = createContext<AuthState | null>(null)

interface TokenResponse {
  access_token: string
  user: User
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(() => tokenStore.get() !== null)
  const [sessionExpired, setSessionExpired] = useState(false)

  // Session persistence: on reload, re-validate the stored token with the server (role comes from the server).
  useEffect(() => {
    if (!tokenStore.get()) return
    api<User>('/api/auth/me')
      .then(setUser)
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const onExpired = () => {
      setUser(null)
      setSessionExpired(true)
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  }, [])

  const accept = useCallback((res: TokenResponse) => {
    tokenStore.set(res.access_token)
    setSessionExpired(false)
    setUser(res.user)
    return res.user
  }, [])

  const login = useCallback(
    async (email: string, password: string, role: Role) =>
      accept(await api<TokenResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password, role }) })),
    [accept],
  )

  const demoLogin = useCallback(
    async (role: Role) =>
      accept(await api<TokenResponse>('/api/auth/demo-login', { method: 'POST', body: JSON.stringify({ role }) })),
    [accept],
  )

  const logout = useCallback(() => {
    tokenStore.clear()
    setUser(null)
    setSessionExpired(false)
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, sessionExpired, login, demoLogin, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
