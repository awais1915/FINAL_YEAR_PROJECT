import { useState } from 'react'
import { CheckCircle2, Eye, EyeOff, Lock } from 'lucide-react'
import { Modal } from '@/components/Dialog'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'

function PasswordField({
  label,
  placeholder,
  value,
  onChange,
  autoComplete,
}: {
  label: string
  placeholder: string
  value: string
  onChange: (v: string) => void
  autoComplete: string
}) {
  const [show, setShow] = useState(false)
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
      <div className="relative">
        <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type={show ? 'text' : 'password'}
          className={inputCls}
          placeholder={placeholder}
          value={value}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 transition hover:text-slate-600 dark:hover:text-slate-200"
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </label>
  )
}

export function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  function close() {
    setCurrent('')
    setNext('')
    setConfirm('')
    setError(null)
    setDone(false)
    onClose()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (next.length < 8) return setError('New password must be at least 8 characters.')
    if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) return setError('New password must contain a letter and a number.')
    if (next !== confirm) return setError('New password and confirmation do not match.')
    setBusy(true)
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: current, new_password: next, confirm_password: confirm }),
      })
      setDone(true)
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password.')
    } finally {
      setBusy(false)
    }
  }

  const hasLen = next.length >= 8
  const hasMix = /[A-Za-z]/.test(next) && /\d/.test(next)
  const matches = confirm.length > 0 && next === confirm

  return (
    <Modal
      open={open}
      title="Change Password"
      description="Update your account password. Use at least 8 characters with a letter and a number."
      onClose={close}
      maxWidthClass="max-w-md"
    >
      {done ? (
        <div className="space-y-5 py-2 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <CheckCircle2 size={26} />
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-slate-900 dark:text-slate-100">Password Updated</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your password has been changed successfully. Use your new password next time you sign in.
            </p>
          </div>
          <div className="flex justify-center">
            <Button onClick={close}>Done</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <PasswordField
            label="Current password"
            placeholder="Enter current password"
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
          />
          <PasswordField
            label="New password"
            placeholder="At least 8 characters"
            value={next}
            onChange={setNext}
            autoComplete="new-password"
          />
          <PasswordField
            label="Confirm new password"
            placeholder="Re-enter new password"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
          />

          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span className={hasLen ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                {hasLen ? '✓' : '•'} 8+ characters
              </span>
              <span className={hasMix ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                {hasMix ? '✓' : '•'} Letter &amp; number
              </span>
              <span className={matches ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                {matches ? '✓' : '•'} Passwords match
              </span>
            </div>
          </div>

          {error && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !current || !next || !confirm}>
              {busy ? 'Saving…' : 'Update Password'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
