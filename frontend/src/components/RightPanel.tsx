import { Bell, CalendarDays, Megaphone } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/primitives'
import type { Role } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { useApi } from '@/lib/useApi'

interface Meet { id: number; title: string; scheduled_at: string; status: string; is_host: boolean }
interface Notif { id: number; title: string; body: string | null; read: boolean; created_at: string }
interface Ann { id: number; title: string; created_at: string }

function Section({ title, icon, to, children }: { title: string; icon: ReactNode; to: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">{icon}{title}</h3>
        <Link to={to} className="text-xs font-medium text-primary hover:underline dark:text-blue-400">View all</Link>
      </div>
      {children}
    </section>
  )
}

const Empty = ({ text }: { text: string }) => <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">{text}</p>

/** Live side panel shown next to the dashboards (real data only; each list has an empty state). */
export function RightPanel({ role }: { role: Role }) {
  const hasMeetings = true                         // the Coordinator sees all sections' meetings (joining is optional)
  const meetings = useApi<{ items: Meet[] }>(hasMeetings ? '/api/meetings?when=upcoming' : null)
  const notifs = useApi<{ items: Notif[] }>('/api/notifications')
  const anns = useApi<{ items: Ann[] }>('/api/announcements')

  return (
    <aside className="hidden w-80 shrink-0 2xl:block" aria-label="Activity">
      <Card className="sticky top-20 max-h-[calc(100vh-6rem)] space-y-6 overflow-y-auto p-5">
        {hasMeetings && (
          <Section title="Upcoming meetings" icon={<CalendarDays size={15} className="text-primary dark:text-blue-400" />} to={`/${role}/meetings`}>
            {meetings.data && meetings.data.items.length > 0 ? (
              <ul className="space-y-2">
                {meetings.data.items.slice(0, 3).map((m) => (
                  <li key={m.id} className="ips-fade-up rounded-xl border border-slate-200/70 p-3 text-xs dark:border-slate-800">
                    <p className="font-semibold text-slate-800 dark:text-slate-100">{m.title}</p>
                    <p className="text-slate-500 dark:text-slate-400">{fmtDateTime(m.scheduled_at)}</p>
                    {m.status === 'live' && (
                      <Link to={`/meet/${m.id}`} className="mt-1 inline-flex rounded-md bg-green-600 px-2 py-1 font-medium text-white">Live: join now</Link>
                    )}
                  </li>
                ))}
              </ul>
            ) : <Empty text={meetings.loading ? 'Loading…' : 'No upcoming meetings'} />}
          </Section>
        )}
        <Section title="Notifications" icon={<Bell size={15} className="text-amber-500" />} to={`/${role}/notifications`}>
          {notifs.data && notifs.data.items.length > 0 ? (
            <ul className="space-y-2">
              {notifs.data.items.slice(0, 4).map((n) => (
                <li key={n.id} className="flex gap-2 text-xs">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-slate-300 dark:bg-slate-600' : 'bg-primary'}`} aria-hidden />
                  <div className="min-w-0"><p className={`truncate ${n.read ? 'text-slate-600 dark:text-slate-400' : 'font-semibold text-slate-800 dark:text-slate-100'}`}>{n.title}</p>
                    <p className="text-[11px] text-slate-400">{fmtDateTime(n.created_at)}</p></div>
                </li>
              ))}
            </ul>
          ) : <Empty text={notifs.loading ? 'Loading…' : 'You are all caught up'} />}
        </Section>
        <Section title="Announcements" icon={<Megaphone size={15} className="text-purple-500" />} to={`/${role}/announcements`}>
          {anns.data && anns.data.items.length > 0 ? (
            <ul className="space-y-2">{anns.data.items.slice(0, 3).map((a) => (
              <li key={a.id} className="text-xs"><p className="truncate font-medium text-slate-800 dark:text-slate-100">{a.title}</p><p className="text-[11px] text-slate-400">{fmtDateTime(a.created_at)}</p></li>))}</ul>
          ) : <Empty text={anns.loading ? 'Loading…' : 'No announcements'} />}
        </Section>
      </Card>
    </aside>
  )
}
