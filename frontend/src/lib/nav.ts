import { Bot,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  CalendarDays,
  ClipboardList,
  FileCheck2,
  FileText,
  Globe,
  GraduationCap,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  Settings,
  Sparkles,
  Upload,
  UserCheck,
  UserCircle,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { Role } from '@/lib/api'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

export const ROLE_LABEL: Record<Role, string> = {
  student: 'Student Portal',
  coordinator: 'Internship Coordinator',
  supervisor: 'Faculty Supervisor',
}

export const ROLE_DESC: Record<Role, string> = {
  student: 'Explore internships, track applications & offers, manage your profile and submissions',
  coordinator: 'Manage placements, verify applications, oversee batches, sections and supervisors',
  supervisor: 'Monitor assigned students, manage submission tasks, review progress and evaluations',
}

export const NAV: Record<Role, NavItem[]> = {
  student: [
    { to: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: 'internships', label: 'Discover Internships', icon: Briefcase },
    { to: 'recommendations', label: 'AI Matching', icon: Sparkles },
    { to: 'applications', label: 'Applications', icon: ClipboardList },
    { to: 'offers', label: 'Offers', icon: FileCheck2 },
    { to: 'profile', label: 'Profile & CV', icon: UserCircle },
    { to: 'self-found', label: 'Self-Found Internship', icon: Upload },
    { to: 'logs', label: 'Weekly Logs & Reports', icon: FileText },
    { to: 'results', label: 'My Result', icon: Award },
    { to: 'resources', label: 'Learning Resources', icon: BookOpen },
    { to: 'meetings', label: 'Meetings', icon: CalendarDays },
    { to: 'announcements', label: 'Announcements', icon: Megaphone },
    { to: 'support', label: 'Report an Issue', icon: LifeBuoy },
    { to: 'assistant', label: 'AI Assistant', icon: Bot },
    { to: 'notifications', label: 'Notifications', icon: Bell },
  ],
  coordinator: [
    { to: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: 'students', label: 'Students', icon: GraduationCap },
    { to: 'supervisors', label: 'Supervisors', icon: UserCheck },
    { to: 'placement', label: 'Placement Workspace', icon: Sparkles },
    { to: 'opportunities', label: 'Internship Opportunities', icon: Briefcase },
    { to: 'sources', label: 'External Sources', icon: Globe },
    { to: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
    { to: 'ai-matching', label: 'AI Matching', icon: Sparkles },
    { to: 'meetings', label: 'Meetings', icon: CalendarDays },
    { to: 'announcements', label: 'Announcements', icon: Megaphone },
    { to: 'documents', label: 'Documents & Resources', icon: FileText },
    { to: 'support', label: 'Student Issues', icon: LifeBuoy },
    { to: 'settings', label: 'System Settings', icon: Settings },
    { to: 'assistant', label: 'AI Assistant', icon: Bot },
    { to: 'notifications', label: 'Notifications', icon: Bell },
  ],
  supervisor: [
    { to: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: 'students', label: 'Assigned Students', icon: Users },
    { to: 'placements', label: 'Placement Verification', icon: FileCheck2 },
    { to: 'progress', label: 'Weekly Logs & Reports', icon: ClipboardList },
    { to: 'evaluation', label: 'Feedback & Evaluation', icon: FileText },
    { to: 'meetings', label: 'Meetings', icon: CalendarDays },
    { to: 'announcements', label: 'Announcements', icon: Megaphone },
    { to: 'support', label: 'Student Issues', icon: LifeBuoy },
    { to: 'assistant', label: 'AI Assistant', icon: Bot },
    { to: 'notifications', label: 'Notifications', icon: Bell },
  ],
}
