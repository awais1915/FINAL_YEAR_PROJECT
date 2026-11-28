# Implementation Status (Master Change Request Complete — `v2`)

Legend: **Verified** = executed and verified against live PostgreSQL 18.6 (`internship_test`) and Vite/TypeScript production build on laptop.

| Epic / Module | Backend | Frontend | Automated Verification Evidence | Status |
|---|---|---|---|---|
| **Phase 2: Marks & Grading Permissions** | `routers/supervision.py`, `domain/grading.py` | `Evaluation.tsx`, `CoordinatorReports.tsx` | `tests/test_marks_permissions.py` (6 DB tests) + `tests/domain/test_grading.py` | **Verified** |
| **Phase 3: Professional File Uploads** | `domain/files.py`, `domain/cv.py`, `routers/profile.py`, `workflow.py`, `platform.py`, `registration.py` | `components/FileUpload.tsx`, `lib/api.ts` (`uploadWithProgress`), `ProfileCV.tsx`, `SelfFound.tsx`, `Resources.tsx`, `CoordinatorOpportunities.tsx`, `CoordinatorStudents.tsx` | `tests/test_uploads.py` (3 DB tests) + `tests/domain/test_cv.py` + `tests/domain/test_files.py` | **Verified** |
| **Phase 4: Organisation API Integration** | `integrations/org_api.py`, `services/sync.py`, `routers/integrations.py`, `core/config.py` | `CoordinatorSources.tsx` | `tests/test_org_api.py` (4 tests) + `tests/test_external_sync.py` (14 tests) | **Verified** |
| **Phase 5: Role-Specific AI Chatbots (x3)** | `ai/chatbot/*` (`router.py`, `service.py`, `permissions.py`, `retrieval.py`, `context_builder.py`, `response_generator.py`) | `components/ChatWidget.tsx`, `components/AppLayout.tsx` | `tests/test_chatbot.py` (5 DB tests covering Student, Supervisor, Coordinator, reassignment & injection guard) | **Verified** |
| **Phase 6: Batch & Section Management** | `domain/sectioning.py`, `routers/academics.py`, migration `0009` | `CoordinatorStudents.tsx` (Batches & Sections tab) | `tests/domain/test_sectioning_allocation.py` + `tests/test_registration_sections_allocation.py` | **Verified** |
| **Phase 7: Supervisor Allocation Engine** | `domain/allocation.py`, `routers/academics.py`, migration `0009` | `CoordinatorStudents.tsx` (Supervisor Allocation tab) | `tests/domain/test_sectioning_allocation.py` + `tests/test_registration_sections_allocation.py` | **Verified** |
| **Phase 8: Bulk Student Registration** | `domain/student_sheet.py`, `routers/registration.py`, migration `0009` | `CoordinatorStudents.tsx` (Bulk Registration tab) | `tests/domain/test_student_sheet.py` (5 tests) + `tests/test_registration_sections_allocation.py` | **Verified** |
| **Phase 9: Coordinator Administration UI** | `routers/portal.py`, `academics.py`, `registration.py` | `CoordinatorStudents.tsx`, `CoordinatorReports.tsx`, `CoordinatorSources.tsx` | `npm run lint` (`oxlint`) + `npm run build` (`tsc -b && vite build`) | **Verified** |
| **Core E1–E15 Modules** | `auth.py`, `portal.py`, `profile.py`, `opportunities.py`, `ai.py`, `workflow.py`, `supervision.py`, `platform.py`, `insights.py` | All 20 portal pages | `test_auth.py`, `test_rbac.py`, `test_opportunities_api.py`, `test_ai.py`, `test_domain.py` | **Verified** |


## Update (session 4: frontend integrated)
| Area | Status |
|---|---|
| Design system (Akademi-style layout, blue sidebar kept, semantic buttons, colourful reduced-motion-safe charts, right panel) | Built; type-checked only |
| Meeting room + Meetings page | Built; **not run in a browser; real audio/video unverified** |
| Coordinator meetings | Removed (nav, routes, API 403) |
| Chatbot UI (Markdown, copy, regenerate, typing indicator) | Built; type-checked only |
| Frontend helper tests (button tone inference, duration formatting) | 26 assertions executed OK |
| Not built | recording, server-side captions, virtual backgrounds, host transfer, per-track network stats |
