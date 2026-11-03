# AI-Powered Internship Placement and Monitoring System

**Final Year Project (BS Software Engineering)**  
**Department of Software Engineering, Capital University of Science & Technology (CUST), Islamabad, Pakistan**

---

## 📌 Project Overview

The **AI-Powered Internship Placement and Monitoring System** is a centralized full-stack web application designed to streamline the internship lifecycle for university students, faculty supervisors, and departmental internship coordinators.

### Key Pillars:
1. **AI-Driven Recommendation Engine**: Employs semantic matching and skill-gap analysis (Sentence Transformers `all-MiniLM-L6-v2` / TF-IDF) to connect students with optimal internship placements.
2. **End-to-End Placement Management**: Manages university student eligibility (60+ credit hours, CGPA &ge; 2.00), application workflows, and formal offer letter verifications.
3. **Faculty Supervisory Monitoring**: Supports bi-weekly student activity logging, meeting recording, and formative evaluations.
4. **CUST Policy Compliance**: Authoritative grading criteria adhering to CUST Internship Policy (40% On-Site Evaluation, 30% Report & Viva, 25% Faculty Supervisor Evaluation, 5% Activity Logs; 50% passing threshold).

---

## 🏗️ Architecture & Technology Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Radix UI & Lucide icons.
- **Backend**: Python 3.12, FastAPI, SQLAlchemy 2.0 ORM, Alembic migrations, Pydantic v2.
- **Database**: PostgreSQL 18.6 natively hosted on Windows.
- **Security**: Argon2/bcrypt password hashing, JWT bearer authentication with RBAC (Role-Based Access Control) + Database row-level data scoping.
- **SSO Architecture**: Microsoft Entra ID SSO interface pre-wired; Demo Authentication Mode (`AUTH_MODE=demo`) active for rapid local testing.

---

## 🚀 Quick Start & How to Run

### Prerequisites
- Python 3.12+ (installed and accessible in PATH)
- Node.js v20+ / npm v10+
- PostgreSQL 18.6 running locally on port 5432 with database `internship_placement`

---

### Step 1: Start the FastAPI Backend

Open a terminal (PowerShell or Bash) and navigate to the project directory:

```bash
cd "d:\Final Year project\backend"

# Activate Python virtual environment
.\.venv\Scripts\Activate.ps1

# Run database migrations (already up to date)
alembic upgrade head

# Start the FastAPI development server
uvicorn app.main:app --reload --port 8000
```
Backend API will be accessible at:
- **API Root**: `http://localhost:8000`
- **Swagger Interactive API Docs**: `http://localhost:8000/docs`
- **Health Check**: `http://localhost:8000/health`

---

### Step 2: Start the React Frontend

Open a second terminal:

```bash
cd "d:\Final Year project\frontend"

# Start Vite dev server
npm run dev
```
The frontend portal will launch at:
- **URL**: `http://localhost:5173`

---

## 🔑 Demo Login Accounts

Development mode includes 3 pre-seeded accounts accessible by selecting the role and entering credentials (or via the "Trouble signing in?" helper):

| Role | Email | Password | Scoped Access |
|---|---|---|---|
| **Student** | `student@internsync.demo` | `Student@123` | Only own profile, registration, assigned supervisor, and AI matches |
| **Faculty Supervisor** | `supervisor@internsync.demo` | `Supervisor@123` | Only assigned students (Dr. Ahmed Raza sees 4 students) |
| **Internship Coordinator** | `coordinator@internsync.demo` | `Coordinator@123` | Department-wide analytics, cohort directory, and supervisor allocations |

---

## 🧪 Running Automated Tests

```bash
cd "d:\Final Year project\backend"
.\.venv\Scripts\pytest.exe
```
*Current test suite: 43/43 tests passing covering RBAC, JWT validation, role tampering detection, and supervisor scoping.*

---

## 📁 Repository Structure

```text
Final Year project/
├── backend/
│   ├── alembic/              # Database migration scripts
│   ├── app/
│   │   ├── core/             # Configuration & security utilities
│   │   ├── routers/          # Auth, portal, and health endpoints
│   │   ├── db.py             # SQLAlchemy session manager
│   │   ├── models.py         # Authoritative data schema
│   │   ├── seed.py           # Database seeder for demo accounts & CUST policy
│   │   └── main.py           # FastAPI application factory
│   ├── tests/                # Automated pytest test suites
│   ├── pytest.ini            # Pytest configuration
│   └── requirements.txt      # Python dependencies
├── docs/                     # Authoritative CUST specifications & architecture
│   ├── architecture.md
│   ├── database-design.md
│   ├── requirements-analysis.md
│   ├── requirements-traceability.md
│   ├── security-plan.md
│   └── testing-plan.md
├── frontend/
│   ├── public/               # CUST logo, campus courtyard background
│   ├── src/
│   │   ├── components/       # Layouts and UI primitives
│   │   ├── lib/              # API client, auth context, navigation
│   │   ├── pages/            # Role dashboards (Student, Supervisor, Coordinator)
│   │   ├── App.tsx           # Route definitions
│   │   └── main.tsx          # React DOM entry
│   └── package.json          # Node dependencies & build scripts
└── README.md
```

---

## 🛡️ Future University SSO Activation

Microsoft Entra ID (Azure AD) SSO is designed into `app/auth_microsoft.py`. Once CUST IT services provide institutional tenant and client credentials, set `AUTH_MODE=microsoft` in `.env` to enable official campus single sign-on without touching business logic.

