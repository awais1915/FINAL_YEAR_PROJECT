import type { ReactElement } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Card } from '@/components/ui/primitives'
import { useAuth } from '@/lib/auth'
import type { Role } from '@/lib/api'
import { NAV } from '@/lib/nav'
import { Announcements } from '@/pages/Announcements'
import { CoordinatorHome } from '@/pages/CoordinatorHome'
import { CoordinatorMeetings } from '@/pages/CoordinatorMeetings'
import { CoordinatorAIMatching } from '@/pages/CoordinatorAIMatching'
import { CoordinatorOpportunities } from '@/pages/CoordinatorOpportunities'
import { CoordinatorPlacement } from '@/pages/CoordinatorPlacement'
import { CoordinatorReports } from '@/pages/CoordinatorReports'
import { CoordinatorSettings } from '@/pages/CoordinatorSettings'
import { CoordinatorSources } from '@/pages/CoordinatorSources'
import { CoordinatorStudents } from '@/pages/CoordinatorStudents'
import { CoordinatorSupervisors } from '@/pages/CoordinatorSupervisors'
import { EvaluationPage } from '@/pages/Evaluation'
import { ChatPage } from '@/pages/ChatPage'
import { Meetings } from '@/pages/Meetings'
import { Notifications } from '@/pages/Notifications'
import { ProfileCV } from '@/pages/ProfileCV'
import { Recommendations } from '@/pages/Recommendations'
import { Resources } from '@/pages/Resources'
import { SelfFound } from '@/pages/SelfFound'
import { StudentApplications } from '@/pages/StudentApplications'
import { StudentHome } from '@/pages/StudentHome'
import { StudentLogs } from '@/pages/StudentLogs'
import { StudentOffers } from '@/pages/StudentOffers'
import { StudentOpportunities } from '@/pages/StudentOpportunities'
import { StudentResults } from '@/pages/StudentResults'
import { SupervisorHome } from '@/pages/SupervisorHome'
import { SupervisorPlacements } from '@/pages/SupervisorPlacements'
import { SupervisorProgress } from '@/pages/SupervisorProgress'
import { SupervisorStudents } from '@/pages/SupervisorStudents'
import { Support } from '@/pages/Support'

const PAGES: Record<Role, Record<string, () => ReactElement>> = {
  student: {
    dashboard: () => <StudentHome />,
    internships: () => <StudentOpportunities />,
    recommendations: () => <Recommendations />,
    applications: () => <StudentApplications />,
    offers: () => <StudentOffers />,
    profile: () => <ProfileCV />,
    'self-found': () => <SelfFound />,
    logs: () => <StudentLogs />,
    results: () => <StudentResults />,
    resources: () => <Resources />,
    meetings: () => <Meetings />,
    announcements: () => <Announcements />,
    support: () => <Support />,
    assistant: () => <ChatPage />, notifications: () => <Notifications />,
  },
  supervisor: {
    dashboard: () => <SupervisorHome />,
    students: () => <SupervisorStudents />,
    placements: () => <SupervisorPlacements />,
    progress: () => <SupervisorProgress />,
    evaluation: () => <EvaluationPage />,
    meetings: () => <Meetings />,
    announcements: () => <Announcements />,
    support: () => <Support />,
    assistant: () => <ChatPage />, notifications: () => <Notifications />,
  },
  coordinator: {
    dashboard: () => <CoordinatorHome />,
    students: () => <CoordinatorStudents />,
    supervisors: () => <CoordinatorSupervisors />,
    placement: () => <CoordinatorPlacement />,
    opportunities: () => <CoordinatorOpportunities />,
    sources: () => <CoordinatorSources />,
    reports: () => <CoordinatorReports />,
    meetings: () => <CoordinatorMeetings />,
    'ai-matching': () => <CoordinatorAIMatching />,
    announcements: () => <Announcements />,
    documents: () => <Resources />,
    support: () => <Support />,
    settings: () => <CoordinatorSettings />,
    assistant: () => <ChatPage />, notifications: () => <Notifications />,
  },
}

export function ModulePage() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  if (!user) return null

  const item = NAV[user.role].find((n) => pathname.endsWith(`/${n.to}`))
  const render = item ? PAGES[user.role][item.to] : undefined
  if (render) return render()

  return (
    <Card className="space-y-2 p-8 text-center">
      <p className="font-semibold">Page not found</p>
      <Link className="text-primary underline dark:text-blue-400" to="dashboard">
        Back to dashboard
      </Link>
    </Card>
  )
}
