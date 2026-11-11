import { Award, BarChart3, Bell, BookOpen, Briefcase, CalendarDays, ClipboardList, FileText, Globe, GraduationCap, LayoutDashboard, LifeBuoy, Megaphone, Settings, Sparkles, Upload, UserCircle, Users, type LucideIcon } from 'lucide-react'
import type { Role } from '@/lib/api'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

export const ROLE_LABEL: Record<Role, string> = {
  student: 'Student',
  coordinator: 'Internship Coordinator',
  supervisor: 'Faculty Supervisor',
}

export const ROLE_DESC: Record<Role, string> = {
  student: 'Explore internships, track applications, manage your profile',
  coordinator: 'Manage placements, verify applications, track progress',
  supervisor: 'Monitor assigned students, review progress, provide feedback',
}

// Routes mirror the screens on the UI board; pages are filled in during later milestones.
export const NAV: Record<Role, NavItem[]> = {
  student: [
    { to: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: 'internships', label: 'Discover Internships', icon: Briefcase },
    { to: 'recommendations', label: 'AI Matching', icon: Sparkles },
    { to: 'applications', label: 'Applications & Offers', icon: ClipboardList },
    { to: 'profile', label: 'Profile & CV', icon: UserCircle },
    { to: 'self-found', label: 'Self-Found Internship', icon: Upload },
    { to: 'logs', label: 'Logs & Reports', icon: FileText },
    { to: 'results', label: 'My Result', icon: Award },
    { to: 'resources', label: 'Learning Resources', icon: BookOpen },
    { to: 'meetings', label: 'Meetings & Announcements', icon: CalendarDays },
    { to: 'support', label: 'Report an Issue', icon: LifeBuoy },
    { to: 'notifications', label: 'Notifications', icon: Bell },
  ],
  coordinator: [
    { to: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: 'students', label: 'Students & Supervisors', icon: GraduationCap },
    { to: 'placement', label: 'Placement Workspace', icon: Sparkles },
    { to: 'opportunities', label: 'Internship Opportunities', icon: Briefcase },
    { to: 'sources', label: 'External Sources', icon: Globe },
    { to: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
    { to: 'meetings', label: 'Meetings & Announcements', icon: Megaphone },
    { to: 'documents', label: 'Documents & Resources', icon: FileText },
    { to: 'settings', label: 'System Settings', icon: Settings },
    { to: 'notifications', label: 'Notifications', icon: Bell },
  ],
  supervisor: [
    { to: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: 'students', label: 'Assigned Students', icon: Users },
    { to: 'progress', label: 'Student Progress', icon: ClipboardList },
    { to: 'evaluation', label: 'Feedback & Evaluation', icon: FileText },
    { to: 'meetings', label: 'Meetings', icon: CalendarDays },
    { to: 'support', label: 'Student Issues', icon: LifeBuoy },
    { to: 'notifications', label: 'Notifications', icon: Bell },
  ],
}
