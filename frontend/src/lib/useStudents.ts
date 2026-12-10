import { useApi } from '@/lib/useApi'
import type { Role } from '@/lib/api'

export interface StudentRow {
  student_id: number
  registration_id: number
  name: string
  email?: string
  personal_email?: string | null
  phone?: string | null
  reg_no: string
  department?: string
  academic_cohort?: string | null
  semester: number | null
  cgpa: number | null
  stage: string
  supervisor_id?: number | null
  supervisor: string | null
  batch_id?: number | null
  batch_name?: string | null
  section_id?: number | null
  section_name?: string | null
}

/** Students the current staff user may see: assigned students for a supervisor, everyone for the Coordinator. */
export function useStudents(role: Role) {
  const path = role === 'supervisor' ? '/api/supervisor/students' : role === 'coordinator' ? '/api/coordinator/students?limit=100' : null
  const r = useApi<{ students: StudentRow[]; total?: number }>(path)
  return { ...r, students: r.data?.students ?? [] }
}
