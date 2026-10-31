# Requirements analysis

Sources read in full: CUST Internship Policy (9 pp), Faculty Supervisor Handbook v1.0 (SE Dept), and the SRS draft v0.1
(71 pp; Sections 1-8.15 read so far, Sections 8.16-23 are scheduled for review before Phase 6; see "Review status").
The SRS is a *student proposal*, not an approved CUST document. Where the SRS only restates the Policy/Handbook we cite
the Policy/Handbook as the source of truth.

## 1. Confirmed university rules (Policy / Handbook)

| ID | Rule | Source |
|----|------|--------|
| U-01 | Every undergraduate completes an internship of at least 6-8 weeks, generally in summer | Policy 3 |
| U-02 | Types: on-site, virtual, hybrid; paid or unpaid; host must be a registered corporate body | Policy 4 |
| U-03 | Each intern has one Faculty Supervisor and one On-Site/Work Supervisor; the department nominates an Internship Coordinator under the HoD | Policy 5 |
| U-04 | Coordinator: facilitate placement, orientation, assign every student a Faculty Supervisor, keep records, arrange evaluations, compile final assessment | Policy 5.1, 7(f)-(g) |
| U-05 | Faculty Supervisor: meet student at least once every 2 weeks (physical or virtual); review submissions; review site-supervisor assessments; final evaluation | Policy 5.2; Handbook 1 |
| U-06 | Handbook adds: MS Teams/WhatsApp group, introductory meeting, collect offer letter, collect submissions on the portal every 2 weeks, grade reports at weeks 2/4/6, contact site supervisor once during and once at end | Handbook 1 |
| U-07 | On-Site Supervisor: assign work, monitor attendance, report problems to the Coordinator, submit final evaluation | Policy 5.3 |
| U-08 | Student: register after prerequisite credit hours (value not given), weekly activity log, fortnightly submission, final report | Policy 6; 7(c) |
| U-09 | Student-found internships are reviewed and approved by HoD/Coordinator office | Policy Step 3 |
| U-10 | Weightages: On-Site Supervisor 40%, Student Report and Viva 30%, Faculty Supervisor Evaluation 25%, Activity Log 5% (sum 100). Pass at 50% | Policy 7(h)-(i); Handbook 2 |
| U-11 | 2026 SE calendar: registration 16-17 Jul; offer letter 31 Jul; internship 1 Aug - 11 Sep; reports due Fri 14 Aug, 28 Aug, 11 Sep; review 14 Sep; results compiled 15 Sep; grades 17 Sep; PDF record to Coordinator 18 Sep | Handbook calendar |
| U-12 | Forms: Site Supervisor Evaluation (9 items x 1-5), Student Report Form (A text; B rubric 3x5; C rubric 15), Faculty Supervisor Evaluation (5 criteria x 5 = 25), Activity Log (Annexure-D) | Handbook 3 |
| U-13 | Per-student record bundle (PDF): offer letter, activity log, reports 1-3, site evals 1-3, certificate, final report, result | Handbook calendar note |

All of these are stored as **configuration data** (session calendar, weights, forms), never hard-coded.

## 2. Gaps and conflicts (carried from SRS 6.6, plus ours)

Not silently resolved; each is a configuration option or an open question.

| ID | Issue | Handling |
|----|-------|----------|
| G-01 | Who assigns supervisors: Coordinator (Policy 5.1c) vs HoD Office (Step 2) | Coordinator performs assignment; permission is data-driven |
| G-02 | Letter grade vs Pass/Fail | Store weighted % and pass flag only |
| G-03 | Who compiles result (Coordinator vs Faculty Supervisor) | Supervisor submits marks, Coordinator compiles and approves |
| G-05/06 | Raw-score to weighted % conversion; split of the 30% Report/Viva component | Configurable; default marks/max x weight; no invented sub-weights |
| G-08 | Who submits Site Supervisor Evaluation | Student upload **or** coordinator entry (no external login) |
| G-11 | Prerequisite credit hours | Configurable threshold, no default |
| G-12 | Missing official documents (request letter, certificate, report template, viva rubric...) | Marked "official copy required" |
| **P-01** | **Master prompt vs SRS roles:** the SRS lists Super Administrator, Company Representative and HoD; the prompt requires exactly 3 roles and no company portal | Follow the prompt: Student, Faculty Supervisor, Coordinator (also holds Super-Admin duties). Company/site-supervisor actions are entered by the Coordinator or student. SRS FR-028/FR-045 already allow entry on a company's behalf |
| **P-02** | **Authentication:** SRS FR-001..003 specify email+Argon2 password login; the prompt requires Microsoft Entra SSO | Microsoft SSO is the production design; local dev login (bcrypt) exists for development only. Password-reset/activation FRs (FR-002/003) are dropped when SSO is used |
| **P-03** | Prompt lists application states "Offer received/Accepted/Placed/Active/Completed"; SRS 8.16 defines a separate application lifecycle | Use SRS 8.16 for transitions, mapped to the prompt's names in `docs/database-design.md` |
| P-04 | Prompt's "Coordinator manages system configuration and authorised coordinator access" vs "never let users self-grant roles" | Role assignment only via seeded first coordinator (CLI) then coordinator-granted; audited |
| P-05 | SRS FR-012 allows 5 MB CVs and pdfplumber; prompt prefers PyMuPDF | Use PyMuPDF (+ pdfplumber fallback); limit stays configurable (default 5 MB) |

## 3. Review status
- Read: Policy, Handbook, SRS 1-8.15 (functional requirements FR-001..FR-153).
- To read before the phase that needs them: SRS 8.16 transitions, 9 NFRs, 11 AI method/evaluation, 13 ERD/data dictionary,
  16 security, 17 tests, 21 open questions. The matching phase (5) will follow SRS 11; the placement phase (6) will follow 8.16 and 13.
- The "AI Powered internship placement and monitoring system" PDF (Chapter 1 of the report) matches the text you pasted earlier.

