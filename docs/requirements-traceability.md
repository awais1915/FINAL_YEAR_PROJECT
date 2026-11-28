# Requirements traceability matrix

Source: SRS draft v0.1 functional requirements (FR-001..FR-153) read in Sections 8.1-8.15, plus Policy/Handbook rules (U-xx) from
`requirements-analysis.md`. Status values: **Done** (built and tested), **Partial** (built, not fully tested or not to spec), **Todo**,
**Dropped** (replaced by a decision in the master prompt, see P-01/P-02). Test IDs are planned names, not executed tests unless marked "run".

| FR | Module | Phase | Status | Test |
|----|--------|-------|--------|------|
| FR-001 Secure login/logout | Auth | 3 | Partial (dev login only; bcrypt, not Argon2; no refresh/revoke) | T-AUTH-01 (run: login tests pass) |
| FR-002 Account activation | Auth | - | Dropped (SSO onboarding replaces it) | - |
| FR-003 Password recovery | Auth | - | Dropped (SSO) | - |
| FR-004 RBAC role/scope/state | Auth | 3 | Partial (role checks done; 3x3 matrix run: pass; scope/state, route-listing test todo) | T-RBAC-01 (run) |
| FR-005 Sessions | Auth | 3 | Todo | T-AUTH-05 |
| FR-006 User admin / CSV import | Auth | 4 | Todo | T-USER-01 |
| FR-007 Company accounts | Auth | - | Dropped (no company portal) | - |
| FR-008 Email-domain check | Auth | 3 | Todo (needs CUST domain) | T-AUTH-08 |
| FR-010..011 Profile and completion | Student | 4 | Todo | T-PROF-01 |
| FR-012 CV upload validation | Student | 4 | Todo | T-CV-01 |
| FR-013 CV versioning | Student | 4 | Todo | T-CV-02 |
| FR-014 Secure CV access | Student | 4 | Todo | T-CV-03 |
| FR-015 Async extraction, unreadable PDF status | Student/AI | 5 | Todo | T-CV-04 |
| FR-016 Consent management | Student | 4 | Todo | T-CONS-01 |
| FR-017..018 Coordinator student record, eligibility | Coordinator | 4 | Todo | T-ELIG-01 |
| FR-020..021 Organisation record and verification | Opportunities | 4 | Todo | T-ORG-01 |
| FR-022..028 Opportunity CRUD, approval, search, expiry, duplicates, status, on-behalf | Opportunities | 4 | Todo | T-OPP-01..07 |
| FR-030..032 CV and opportunity text analysis, skill taxonomy | AI | 5 | Todo | T-AI-01..03 |
| FR-033..036 Filters, score, ranking, explanation | AI | 5 | Todo | T-AI-04..07 |
| FR-037 Coordinator review and forwarding | AI/Coordinator | 5 | Todo | T-AI-08 |
| FR-038 Fairness controls | AI | 5 | Todo | T-AI-09 |
| FR-039 Evaluation harness | AI | 5 | Todo | T-AI-10 |
| FR-040..041 Apply, duplicate prevention | Applications | 6 | Todo | T-APP-01..02 |
| FR-042..043 Forwarding with consent, state machine | Applications | 6 | Todo | T-APP-03..04 |
| FR-044..048 Interviews, responses, offers, reminders, gap list | Applications | 6 | Todo | T-APP-05..09 |
| FR-050..056 Offer upload, review, verify, approve, site supervisor, timeline | Placement | 6 | Todo | T-PLC-01..07 |
| FR-060..067 Groups, assignment, reassignment, workload, integrity | Supervision | 7 | Todo | T-ASG-01..08 |
| FR-070..078 Weekly log, fortnightly bundle, review, site eval intake, reminders, final report | Monitoring | 7 | Todo | T-MON-01..09 |
| FR-080..085 Meetings, minutes, compliance, site contact log, issues, link | Meetings | 7 | Todo | T-MTG-01..06 |
| FR-090..094 Announcements, notifications, email, templates | Notifications | 8 | Todo | T-NOT-01..05 |
| FR-100..105 Resource library, bundle export, retention | Documents | 8 | Todo | T-DOC-01..06 |
| FR-110..120 Forms as data, evaluations, weighted result, publication | Evaluation | 7 | Todo | T-EVAL-01..11 |
| FR-130..135 Dashboard and exports | Analytics | 8 | Todo | T-DASH-01..06 |
| FR-140..146 Sessions, stages, withdrawal, exceptions | Lifecycle | 6-7 | Todo | T-LIFE-01..07 |
| FR-150..153 Audit log, controls, data requests | Audit | 3 | Todo | T-AUD-01..04 |
| U-10 weights 40/30/25/5, pass 50 | Evaluation | 7 | Todo (seeded as config) | T-EVAL-05 |
| U-05 meeting interval 14 days | Meetings | 7 | Todo (config) | T-MTG-03 |
| NFRs (SRS 9) | All | 9 | Not yet reviewed | - |


## Role adaptation (decision D-002)
SRS roles Super Admin, Company Representative and HoD are not login roles. Their duties map as follows: platform configuration, audit view and user management -> Coordinator; company applicant review, offer and site-supervisor evaluation -> recorded by Coordinator (or uploaded by Student) as records; HoD oversight -> Coordinator dashboard. Status: Role-adapted; revisit if CUST requires a separate HoD view.

## Epic traceability (build checkpoint "full-scope v1")
| Epic | Backend | Frontend page | Tests | Status |
|---|---|---|---|---|
| E1 Authentication, roles, import | `routers/auth.py`, `deps.py`, `routers/platform.py` | Login, Students & Supervisors | `test_auth.py`, `test_backbone.py`, `domain/test_more.py` | Partial (SSO blocked) |
| E2 Profile and CV | `routers/profile.py`, `domain/cv.py`, `domain/skills.py` | ProfileCV | `domain/test_cv.py`, `test_profile_api.py` | Built |
| E3 Opportunities | `routers/opportunities.py`, `domain/opportunities.py` | StudentOpportunities, CoordinatorOpportunities | `domain/test_opportunities.py`, `test_opportunities_api.py` | Built |
| E4 AI matching | `app/ai/`, `routers/ai.py` | Recommendations | `tests/ai/test_ai.py`, `test_ai_api.py` | Built |
| E5 Applications | `routers/workflow.py`, `domain/lifecycle.py` | StudentOpportunities (apply), StudentApplications, CoordinatorPlacement | `domain/test_domain.py`, `test_journey_api.py` | Built |
| E6 Offers, placement | `routers/workflow.py` | StudentApplications, SelfFound, CoordinatorPlacement | same | Built |
| E7 Assignment | `routers/supervision.py` | CoordinatorStudents | `test_journey_api.py` (scoping) | Built |
| E8 Logs and reports | `routers/supervision.py` | StudentLogs, SupervisorProgress | `test_journey_api.py` | Built |
| E9 Meetings | `routers/supervision.py`, `domain/meetings.py` | Meetings | `domain/test_domain.py`, `test_journey_api.py` | Built |
| E10 Notifications | `routers/platform.py`, `access.py` | Notifications | - | Built (in-app only) |
| E11 Resources | `routers/platform.py`, `domain/files.py` | Resources, Announcements | `domain/test_more.py` | Built |
| E12 Evaluation | `routers/supervision.py`, `domain/grading.py` | Evaluation, StudentResults, CoordinatorReports | `domain/test_domain.py`, `test_journey_api.py` | Built |
| E13 Analytics | `routers/insights.py`, `domain/analytics.py` | 3 dashboards, CoordinatorReports | `domain/test_more.py` | Built |
| E14 Sessions/config | `routers/platform.py` | CoordinatorSettings | - | Built |
| E15 Audit | `audit.py`, `routers/platform.py` | CoordinatorSettings | `test_backbone.py` | Built |
| External discovery | `integrations/`, `services/sync.py` | CoordinatorSources | `tests/test_jobicy.py`, `test_sync_logic.py` | Built (live call unverified) |

## AI assistants (change request 2026-11-23)
| Requirement | Implementation | Tests | Status |
|---|---|---|---|
| Three role-isolated assistants | `service.get_welcome/ask`, `prompts.py`, role from token | `test_chatbot_conversations.py` | Built; DB tests not run |
| Backend authorisation before retrieval | `policy.decide_access`, `permissions.evaluate_query_access` | `tests/ai/test_chatbot_policy_rag.py` (executed) | Verified (logic) |
| Provider independence, Ollama + API | `providers/*`, `factory.py`, config | `tests/ai/test_chatbot_providers.py` (executed) | Verified with fake HTTP; real model untested |
| RAG over policy/handbook/SRS with citations | `rag.py`, `backend/knowledge/` | `test_chatbot_policy_rag.py` (executed) | Verified |
| Conversation management, owner-only | `ChatConversation`, migration 0012, router | `test_chatbot_conversations.py` | Built; not run |
| Chat page + floating assistant, safe cards/markdown | `ChatPage.tsx`, `ChatWidget.tsx`, `components/chat/*`, `lib/markdown.ts` | markdown parser 22 assertions (executed) | Built; not run in browser |
