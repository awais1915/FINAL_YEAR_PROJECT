import { useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, FileUp, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

export type UploadStatus = 'idle' | 'uploading' | 'success' | 'error'

export interface FileUploadProps {
  label?: string
  accept: string
  allowedExtensions: string[]
  maxSizeMB: number
  file: File | null
  onFileSelect: (file: File | null) => void
  status?: UploadStatus
  progress?: number
  errorMessage?: string | null
  successMessage?: string | null
  onRetry?: () => void
  disabled?: boolean
  ariaLabel?: string
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function validateClientFile(file: File, allowedExtensions: string[], maxSizeMB: number): string | null {
  if (file.size === 0) return 'The selected file is empty.'
  if (file.size > maxSizeMB * 1024 * 1024) {
    return `File is too large (${formatBytes(file.size)}). Maximum allowed size is ${maxSizeMB} MB.`
  }
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  const normalizedAllowed = allowedExtensions.map((e) => e.replace(/^\./, '').toLowerCase())
  if (!normalizedAllowed.includes(ext)) {
    return `Unsupported file type (.${ext || 'unknown'}). Allowed: ${normalizedAllowed.map((e) => e.toUpperCase()).join(', ')}.`
  }
  return null
}

export function FileUpload({
  label,
  accept,
  allowedExtensions,
  maxSizeMB,
  file,
  onFileSelect,
  status = 'idle',
  progress = 0,
  errorMessage,
  successMessage,
  onRetry,
  disabled = false,
  ariaLabel,
}: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [clientError, setClientError] = useState<string | null>(null)

  const isBusy = status === 'uploading' || disabled
  const activeError = clientError || (status === 'error' ? errorMessage : null)

  function handleChange(selected: File | null) {
    setClientError(null)
    if (!selected) {
      onFileSelect(null)
      return
    }
    const err = validateClientFile(selected, allowedExtensions, maxSizeMB)
    if (err) {
      setClientError(err)
      onFileSelect(null)
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    onFileSelect(selected)
  }

  function handleClear() {
    setClientError(null)
    onFileSelect(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-sm dark:border-slate-800 dark:bg-slate-900/60">
      {label && <div className="font-medium text-slate-800 dark:text-slate-200">{label}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            aria-label={ariaLabel || label || 'Choose file'}
            disabled={isBusy}
            className="sr-only"
            onChange={(e) => handleChange(e.target.files?.[0] ?? null)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => inputRef.current?.click()}
            className="gap-1.5"
          >
            <FileUp size={15} />
            {file ? 'Replace File' : 'Choose File'}
          </Button>

          {file ? (
            <span className="truncate font-medium text-slate-800 dark:text-slate-100" title={file.name}>
              {file.name}{' '}
              <span className="text-xs font-normal text-slate-500">({formatBytes(file.size)})</span>
            </span>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">No file chosen</span>
          )}
        </div>

        {file && status !== 'uploading' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClear}
            disabled={isBusy}
            aria-label="Remove selected file"
            className="gap-1 text-slate-600 dark:text-slate-300"
          >
            <Trash2 size={14} /> Remove
          </Button>
        )}
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        Allowed formats: <strong>{allowedExtensions.map((e) => e.replace(/^\./, '').toUpperCase()).join(', ')}</strong> · Maximum size: <strong>{maxSizeMB} MB</strong>
      </p>

      {(status === 'uploading' || (status === 'success' && progress === 100)) && (
        <div className="space-y-1 pt-1" role="region" aria-label="Upload progress">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="text-slate-600 dark:text-slate-300">
              {status === 'uploading' ? (progress >= 95 ? 'Processing on server…' : 'Uploading file…') : 'Upload confirmed by server'}
            </span>
            <span className="text-slate-700 dark:text-slate-200">{progress}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className={`h-full transition-all duration-150 ${status === 'success' ? 'bg-emerald-600' : 'bg-primary'}`}
              style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
            />
          </div>
        </div>
      )}

      {status === 'success' && (
        <div role="status" className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 size={15} />
          <span>{successMessage || 'Upload complete and verified by server.'}</span>
        </div>
      )}

      {activeError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          <span className="flex items-center gap-1.5">
            <AlertCircle size={15} className="shrink-0" />
            <span>{activeError}</span>
          </span>
          {status === 'error' && onRetry && file && (
            <Button type="button" size="sm" variant="outline" onClick={onRetry} className="h-7 gap-1 px-2 text-xs">
              <RefreshCw size={12} /> Retry
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
