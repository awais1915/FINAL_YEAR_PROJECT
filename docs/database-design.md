# Database design

PostgreSQL via SQLAlchemy 2.0 + Alembic. Implemented so far (migration `0001`): `users`, `student_profiles`,
`supervisor_profiles`, `coordinator_profiles`. Everything else below is **planned**.

## Authoritative sources (one place per business fact)
| Fact | Source of truth |
|------|-----------------|
| A student's placement stage | `placements.status` (derived views/queries only; never copied) |
| Active supervisor | `supervisor_assignments` row with `ended_at IS NULL` (partial unique index: one per registration) |
| Application state | `applications.status`, history in `application_status_history` |
| Offer acceptance | `offers.status`; a placement is created only in the verify transaction |
| Weights / policy values | `system_config`, `evaluation_components` |

## ER diagram (planned)
```mermaid
erDiagram
  users ||--o| student_profiles : has
  users ||--o| supervisor_profiles : has
  users ||--o| coordinator_profiles : has
  academic_sessions ||--o{ registrations : contains
  student_profiles ||--o{ registrations : registers
  registrations ||--o{ supervisor_assignments : has
  student_profiles ||--o{ cv_documents : uploads
  cv_documents ||--o| cv_extractions : parsed_into
  organisations ||--o{ opportunities : offers
  opportunities ||--o{ opportunity_skills : requires
  skills ||--o{ opportunity_skills : in
  skills ||--o{ student_skills : in
  student_profiles ||--o{ student_skills : has
  registrations ||--o{ applications : submits
  opportunities ||--o{ applications : receives
  applications ||--o{ application_status_history : logs
  applications ||--o{ offers : yields
  registrations ||--o{ offers : receives
  offers ||--o| placements : verified_as
  registrations ||--o{ placements : has
  registrations ||--o{ meetings : has
  meetings ||--o{ meeting_participants : invites
  meetings ||--o{ action_items : creates
  registrations ||--o{ activity_logs : weekly
  registrations ||--o{ progress_reports : fortnightly
  registrations ||--o{ evaluations : scored
  users ||--o{ notifications : receives
  users ||--o{ audit_logs : acts
  student_profiles ||--o{ ai_recommendations : gets
```

## Planned tables (by phase)
- **P3**: `academic_sessions`, `registrations`, `system_config`, `audit_logs`, `consents`, `access_requests`.
- **P4**: `skills`, `skill_aliases`, `student_skills`, `cv_documents` (version, checksum, active flag), `organisations`, `opportunities`, `opportunity_skills`.
- **P5**: `cv_extractions`, `ai_recommendations` (score components JSON, model/config version), `match_labels` (evaluation set).
- **P6**: `applications`, `application_status_history`, `interviews`, `offers`, `placements`, `offer_reviews`.
- **P7**: `supervisor_assignments`, `student_groups`, `meetings`, `meeting_participants`, `meeting_minutes`, `action_items`, `activity_logs`,
  `progress_reports`, `form_definitions`, `evaluations`, `evaluation_scores`, `results`, `issue_reports`, `site_supervisors`.
- **P8**: `announcements`, `resource_documents`, `notifications`, `notification_deliveries`, `notification_preferences`.

## Key constraints (planned)
- `UNIQUE(registration_id, opportunity_id)` on applications (FR-041).
- Partial unique index: one open supervisor assignment per registration (FR-066).
- Partial unique index: one active placement per registration (FR-143).
- One weekly log per (registration, week) (FR-070); one evaluation per (registration, form, report_no, evaluator).
- Audit log append-only (no update/delete route; DB revoke in production).
- All timestamps `timestamptz` in UTC.

## Application status mapping
SRS 8.16 lifecycle (draft, submitted, forwarded, under review, shortlisted, interview, offer received, accepted/declined/rejected, withdrawn, expired)
is the application state machine. "Placement pending verification / Placed / Active / Completed" belong to `placements.status`, so an application
never claims a placement.

