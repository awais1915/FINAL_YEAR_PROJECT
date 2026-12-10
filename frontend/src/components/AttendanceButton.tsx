import { useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { downloadFile } from '@/lib/api'

/** Downloads the Excel attendance of an ended meeting (host supervisor or Coordinator; the API enforces who may). */
export function AttendanceButton({ meeting }: { meeting: { id: number; title: string; status: string; started_at?: string | null; scheduled_at: string } }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (meeting.status !== 'ended' && meeting.status !== 'completed') return null
  const day = (meeting.started_at ?? meeting.scheduled_at).slice(0, 10)
  const fallback = `Attendance - ${meeting.title} - ${day}`.replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim() + '.xlsx'
  return (
    <>
      <Button size="sm" variant="outline" aria-label="Download attendance" disabled={busy}
        onClick={() => {
          setBusy(true)
          setError(null)
          downloadFile(`/api/meetings/${meeting.id}/attendance?format=xlsx`, fallback)
            .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Download failed'))
            .finally(() => setBusy(false))
        }}>
        <FileSpreadsheet size={14} /> {busy ? 'Preparing…' : 'Download attendance'}
      </Button>
      {error && <span role="alert" className="text-xs text-rose-600">{error}</span>}
    </>
  )
}
