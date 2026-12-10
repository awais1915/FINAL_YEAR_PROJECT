import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/primitives'

export interface ModalProps {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  maxWidthClass?: string
}

export function Modal({ open, title, description, onClose, children, maxWidthClass = 'max-w-lg' }: ModalProps) {
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    // keep the page behind the dialog from scrolling (important on phones)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`relative max-h-[92dvh] w-full ${maxWidthClass} overflow-y-auto overscroll-contain rounded-t-2xl border border-slate-200 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-h-[90vh] sm:rounded-2xl sm:p-6 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  busy?: boolean
  extraActionLabel?: string
  extraActionDestructive?: boolean
  onExtraAction?: () => void
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  extraActionLabel,
  extraActionDestructive = true,
  onExtraAction,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidthClass="max-w-md">
      <div className="space-y-4 text-sm">
        <div className="flex items-start gap-3">
          {(destructive || onExtraAction) && (
            <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <AlertTriangle size={17} />
            </span>
          )}
          <p className="text-slate-600 dark:text-slate-300">{message}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onConfirm}
            disabled={busy}
            className={destructive ? 'bg-rose-600 text-white hover:bg-rose-700' : ''}
          >
            {busy ? 'Processing…' : confirmLabel}
          </Button>
          {onExtraAction && extraActionLabel && (
            <Button
              type="button"
              size="sm"
              onClick={onExtraAction}
              disabled={busy}
              className={extraActionDestructive ? 'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-700' : ''}
            >
              {busy ? 'Processing…' : extraActionLabel}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export interface PromptDialogProps {
  open: boolean
  title: string
  message: string
  placeholder?: string
  initialValue?: string
  required?: boolean
  confirmLabel?: string
  busy?: boolean
  onConfirm: (value: string) => void
  onCancel: () => void
}

export function PromptDialog({
  open,
  title,
  message,
  placeholder = '',
  initialValue = '',
  required = false,
  confirmLabel = 'Submit',
  busy = false,
  onConfirm,
  onCancel,
}: PromptDialogProps) {
  const [val, setVal] = useState(initialValue)

  useEffect(() => {
    if (open) setVal(initialValue)
  }, [open, initialValue])

  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidthClass="max-w-md">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (required && !val.trim()) return
          onConfirm(val.trim())
        }}
        className="space-y-4 text-sm"
      >
        <p className="text-slate-600 dark:text-slate-300">{message}</p>
        <Input
          value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder={placeholder}
          required={required}
          autoFocus
        />
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy || (required && !val.trim())}>
            {busy ? 'Saving…' : confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
