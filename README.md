# AI Mentor

**AI Mentor is an AI-powered learning and career guidance platform.** It assesses a
learner's current skills, finds the gap to a chosen career role, builds a deterministic
learning path, and writes personalised text lessons with AI — tracking progress along
the way.

> **Repository status — read this first**
> This repository holds the **Phase 1 specification** (`Doccumnets/`) and a **runnable
> code scaffold** built to that specification: React web app, Express User API, Python
> AI service, database migrations, role seeds, shared types, CI and project docs.
> The learner flow is now wired end to end: landing, sign up/sign in, onboarding,
> role ranking, quizzes, path, saved outlines/lessons and lesson checks. Only the admin
> CRUD routes remain `501 NOT_IMPLEMENTED`; Google sign-in also awaits the existing
> provider code. See [Implementation status](#implementation-status) for the full table.
> The SRS names `github.com/Deepak3699/Ai_Mentor` as the repository whose existing code
> is reused for login and other shared services.

---

## Contents

- [Getting started](#getting-started)
- [Implementation status](#implementation-status)
- [What Phase 1 delivers](#what-phase-1-delivers)
- [How the learner flow works](#how-the-learner-flow-works)
- [Feature set](#feature-set)
- [Product rules and design principles](#product-rules-and-design-principles)
- [Architecture](#architecture)
- [Technology stack](#technology-stack)
- [Data model](#data-model)
- [Role seed files](#role-seed-files)
- [API overview](#api-overview)
- [Non-functional targets](#non-functional-targets)
- [Roadmap](#roadmap)
- [Decisions](#decisions)
- [Repository layout](#repository-layout)
- [Documentation index](#documentation-index)
- [Team and working agreement](#team-and-working-agreement)
- [Regenerating the diagrams](#regenerating-the-diagrams)
- [License](#license)

---

## Getting started

Prerequisites: Node.js 20+, Python 3.10+, and Docker (for PostgreSQL and Redis).

```powershell
npm install
Copy-Item .env.example .env          # then fill in JWT_SECRET and provider keys
docker compose up -d                 # PostgreSQL on 5432, Redis on 6379
# If 5432 is busy: set POSTGRES_PORT=5433 in .env and match DATABASE_URL
npm run migrate                      # apply db/migrations (additive + reversible)
npm run lint
npm test
npm run dev:api                      # http://localhost:4000
npm run dev:web                      # http://localhost:5173
```

The Python AI service runs separately:

```powershell
cd services/ai_service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:AI_PROVIDER_MODE = "mock"       # CI and local tests never use real quota
uvicorn app.main:app --reload --port 8000
```

`AI_PROVIDER_MODE=mock` returns deterministic fixtures, so the whole stack works
without API keys. Switch to `gemini` or `groq` with the matching key in `.env`.

**Docker option:** `Copy-Item .env.example .env`, then `npm run docker:up`. That starts
PostgreSQL, Redis, the migration job, the API (4000), the AI service (8000) and the web
app (5173) together. See [docs/DOCKER.md](docs/DOCKER.md) for how to operate the stack.

**Demo logins (your own laptop only; these passwords are public, never use them on a server):**

| For | Login | Notes |
|---|---|---|
| The web app | `learner01@aimentor.dev` to `learner20@aimentor.dev`, password `DemoPass123` | Run `npm run seed:demo` once after `docker:up` |
| The database, to add and edit data | user `ai_mentor_editor`, password `editor_demo`, database `ai_mentor`, `localhost:5432` | Can read, add and edit rows; cannot delete rows or change tables (schema changes go through migrations). Made by the Docker stack on every start: [db/dev/editor-role.sql](db/dev/editor-role.sql) |
| The database, as owner | user `ai_mentor`, password `ai_mentor` | For migrations only |

Open the database from the terminal with
`docker exec -it ai-mentor-postgres-1 psql -U ai_mentor_editor -d ai_mentor`, or point DBeaver or pgAdmin at the values above.

## Implementation status

| Area | Status | Notes |
|------|--------|-------|
| Spec and diagrams | Complete | Final SRS v1.0, change list, six diagrams and editable Graphviz sources |
| Web app shell | Implemented | Premium landing page, login/create account, reactive auth, five-step onboarding, role ranking, quiz, dashboard and lesson screens with all four IF-01 states |
| User API shell | Implemented | Health, CORS/helmet, versioned routes, JWT/ownership middleware, error contract, rate-limit fallback, feature-flag guard |
| Deterministic logic | Implemented | Gap calculation, path ordering (FR-B07), role fit (FR-B12), seed validation (DT-02) with unit tests |
| AI service | Scaffold + core | Prompt registry, provider interface (Gemini/Groq/Mock), validation, safety, retry/backup orchestration with tests |
| Database | Implemented | Eight reversible migrations: 12 SRS tables, proposed operational tables, auth and workflow columns |
| Seeds and flags | Complete | Seven role seed files, syllabus mapping, foundation skills, all Phase 2 settings off |
| CI and docs | Complete | GitHub Actions (lint, tests, build, secret scan), CONTRIBUTING, SECURITY, product flow, architecture, API contract |
| Dashboard endpoints | Complete | `GET /learning/dashboard`, `GET /path`, `GET /path/:pathId`: role, verified and target levels, next topic, percent complete (FR-B17 to FR-B20) |
| Business endpoints | Implemented | Email/password auth, onboarding save/read/update, role fit and selection, quiz generation/scoring/retest, deterministic path generation, cached outlines and lessons, lesson checks and topic completion; admin CRUD remains stubbed |

`README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/product-flow.md` and
`ai_service/README.md` are the repository documents referenced by the SRS.

---

## What Phase 1 delivers

Phase 1 is **a working website with LLMs**. The release condition is simple:

> A new student can sign up, complete the onboarding form and quizzes, see a learning
> path, and read one AI-written lesson without help.

The scope, requirement IDs, priorities, and verification checks are defined in the
final **Software Requirements Specification v1.0 (29 Nov 2026)** linked below. That
document is the agreement between the senior team lead, the team lead, and the team.

## How the learner flow works

1. **Sign in** with email/password or Google. A learner without a completed profile is
   sent to onboarding.
2. **Onboard** — qualification, year of study, languages and tools known, college
   syllabus subjects covered, and a role choice or **"Not sure yet"**. Progress is saved
   after each step.
3. **Choose a direction** — a role-focused learner goes straight to their role; an
   undecided learner rates six foundation skills and sees roles ranked by fit, choosing
   a role now or later.
4. **Prove it** — a 10-question quiz per claimed skill is generated by AI and scored on
   the server. Six correct answers (60%) keep the claimed level; a lower score triggers
   a re-test at a lower level. Only quizzes change the **verified level**.
5. **Get a path** — `gap = max(target level − verified level, 0)`. Items are ordered by
   unmet prerequisites, then importance (high → low), then gap (large → small), then
   skill key (A → Z), with a one-line reason built from stored data (no AI call). Role
   fit is an importance-weighted percentage computed by code, not by AI.
6. **Learn** — each path item gets a 4–6 topic outline and a five-part text lesson
   (objectives, explanation, code examples, practice, summary). Both are generated once,
   validated, cached, and reused.
7. **Check progress** — a five-question lesson check (3/5 passes) marks a topic done but
   does not raise a verified level; the dashboard shows the role, verified levels, next
   topic, and percent complete.

## Feature set

Statuses come from the change list: **Reuse** = already in the repository, **Change** =
exists and needs edits, **Build** = new. **Must** requirements block release; **Should**
requirements are cut first.

| # | Feature | Status | Priority |
|---|---------|--------|----------|
| 1 | Login with email and Google; new learners go to onboarding | Reuse | Must |
| 2 | Onboarding form: qualification, year, many roles, skill levels | Change | Must |
| 3 | "Not sure yet" path with fit-ranked role suggestions | Build | Must |
| 4 | Known languages and tools (C, Java, Python, JavaScript, …) | Build | Must |
| 5 | College syllabus checklist giving a Beginner head start | Build | Should |
| 6 | One seed file per role; adding a role needs no code change | Change | Must |
| 7 | Form draft saved after every step | Build | Should |
| 8 | AI skill quiz: 10 questions per claimed skill; answers kept server-side | Build | Must |
| 9 | Server scoring: 6/10 keeps the level; lower scores trigger a re-test | Build | Must |
| 10 | Gap calculation: target level minus verified level | Build | Must |
| 11 | Ordered learning path: prerequisites → importance → gap | Build | Must |
| 12 | One-line reason per path item, from stored data without an AI call | Build | Should |
| 13 | Dashboard: role, verified levels, next topic, percent complete | Build | Must |
| 14 | Saved, reusable topic outline (4–6 topics) per path item | Build | Must |
| 15 | Text lesson on click with five parts | Build | Must |
| 16 | Lesson cache: reopening a lesson makes no AI call | Build | Must |
| 17 | Five-question lesson check scored on the server | Build | Should |
| 18 | AI format validation, 3 retries, Groq backup, friendly retry message | Build | Must |
| 19 | Unsafe code and unknown links rejected and regenerated | Build | Must |
| 20 | Rate-limit message "try again in a moment", losing no work | Build | Must |
| 21 | Gemini as primary and Groq as backup behind one provider interface | Reuse | Must |
| 22 | Video, voice, catalog and payments switched off by settings | Change | Must |
| 23 | Six new tables via reversible, additive migrations | Build | Must |
| 24 | Mock AI for tests so CI never uses real quota | Build | Must |
| 25 | CI with tests and secret scanning stays on | Reuse | Must |

Seven roles ship in Phase 1, each from its own seed file: **DevOps, Full-Stack Web
Development, Backend Development, AI and ML, Data Analyst, Cybersecurity, and Software
Engineer**.

## Product rules and design principles

These rules are explicit in the SRS and the architecture diagrams:

- **Deterministic where possible.** Quiz scoring, role fit, gap calculation, and path
  ordering are plain code, not AI decisions.
- **AI output is untrusted until validated.** Every generation goes through a JSON/schema,
  safety, and relevance gate before it is persisted; 3 retries, then the backup model,
  then a friendly error.
- **No personal data in prompts or saved content.** Prompts carry only skill keys,
  levels, and topics.
- **Answer keys stay on the server.** Quiz answers are never sent to the browser before
  submission.
- **PostgreSQL is the system of record; Redis is disposable** (rate counters and cache
  only). There is no separate queue in Phase 1.
- **A lesson check only marks a topic done.** It never raises a verified level.
- **Skills levels are 0–3** (None, Beginner, Intermediate, Advanced) and the pass mark
  is **60% (6 of 10)** everywhere.

## Architecture

![AI Mentor production target architecture](<Doccumnets/AI Mentor Architecture/Production Architecture.png>)

The system is a modular monolith with five layers:

| Layer | Components |
|-------|------------|
| Presentation | Responsive React + TypeScript SPA; TanStack Query recommended for the API client |
| API edge | Express routes, request validation, JWT/session, RBAC, ownership checks, rate limits, versioned REST under `/api/v1` |
| Domain | Identity & learner, assessment, career & path, learning content, admin/operations |
| AI content plane | Centralised LLM orchestrator (task routing, prompt registry, model selection, retries/fallback, quota and cost tracking), cache/quota check, output quality gate, optional isolated code evaluator; Gemini primary, Groq backup |
| Data & operations | PostgreSQL/NeonDB as system of record, Redis for disposable cache/rate counters, OpenTelemetry-based logs/metrics/traces/alerts, and security/delivery controls (secrets, TLS, CI/CD, migrations, backup/restore, rollback) |

The AI orchestrator is called only for question, outline, and lesson generation. Career
decisions and dashboard reads stay deterministic in the domain layer.

## Technology stack

| Concern | Choice |
|---------|--------|
| Front end | React + TypeScript, responsive from 360 px, keyboard accessible |
| User API | Node.js / Express, JWT auth, RBAC, `/api/v1` REST, optional SSE for lessons |
| AI service | Python service behind a single provider interface |
| AI providers | Gemini (primary), Groq (backup), free tiers |
| Database | PostgreSQL on NeonDB — source of truth |
| Cache / limits | Redis — rate-limit counters and rebuildable cache |
| Observability | OpenTelemetry, structured logs, metrics, traces, alerts |
| Testing | pytest, Supertest, Playwright, respx, k6; mock AI in CI |
| Delivery | CI with tests and secret scanning; reversible, additive migrations |

## Data model

The 12-table SRS schema is grouped as follows (all primary keys are UUIDs):

| Group | Tables |
|-------|--------|
| Identity | `Users`, `Student_Profile` |
| Reference catalog | `Skills`, `Roles`, `Role_Skills` |
| Skill verification | `Student_Skills`, `Quiz_Results`, `Quiz_Questions` |
| Learning | `Learning_Path`, `Topic_Progress` |
| Reusable AI content | `Topic_Outlines`, `Lessons` |

`Topic_Outlines` and `Lessons` are shared across learners, keyed by skill, verified level,
and prompt version. Cache keys look like `outline:python:2:v1` and
`lesson:docker:containers:2:v1`. Raising the prompt version retires older saved content.

The change list plans **six additive migrations** for these tables. The final SRS
supersedes that plan with the 12-table design above; it does not define a separate list
of six additional tables. Every migration must be additive, reversible, tested on a
database copy first, and safe for existing data.

Implementation checks: foreign keys and composite uniqueness, `CHECK` constraints for
levels 0–3 and importance 1–3, bounded quiz scores, indexes on owner/lookup columns,
explicit `ON DELETE` rules, and transactions around quiz submission, verified-level
updates, path rebuilds, and topic completion.

## Role seed files

A role is data, not code. Each role has one seed file holding its skills, target levels,
importance, stage, and prerequisites:

```json
{
  "role": "DevOps Engineer",
  "skills": [
    { "skill_key": "linux",  "target_level": 2, "importance": 3, "stage": 1, "prerequisites": [] },
    { "skill_key": "docker", "target_level": 3, "importance": 3, "stage": 2, "prerequisites": ["linux"] },
    { "skill_key": "python", "target_level": 2, "importance": 2, "stage": 1, "prerequisites": [] }
  ]
}
```

Rules: unique role names and skill keys; levels 0–3; importance 1–3; stages 1–4;
prerequisites must exist in the same file and form no loops. An invalid file is rejected
as a whole. Valid files are loaded into `Roles`, `Skills`, and `Role_Skills` at startup
and whenever the file changes.

Ticked college subjects map to Beginner starting levels (still unverified):

| College subject | Skill |
|-----------------|-------|
| Computer Networks | Networking |
| Operating Systems | Linux |
| Database Management Systems | SQL |
| Programming | Python |
| Software Engineering | Software Development |

## API overview

All routes are under `/api/v1` and require a JWT unless marked public. Every failure
returns the same JSON error shape (`success`, `error.code`, `error.message`, `error.details`)
with a matching HTTP status (400, 401, 403, 404, 422, 429, 503).

| Group | Endpoints |
|-------|-----------|
| Onboarding | `POST/GET/PUT /onboarding/form` |
| Roles | `GET /roles`, `POST /roles/suggest`, `POST /roles/select` |
| Quiz | `POST /quiz/generate`, `POST /quiz/:quizId/submit`, `GET /quiz/:quizId/result` |
| Path & dashboard | `POST /path/generate`, `GET /path`, `GET /path/:pathId` |
| Content | `GET /path/:pathId/items/:itemId/outline`, `GET /path/:pathId/lessons/:lessonId`, `GET/POST /path/:pathId/lessons/:lessonId/check` |
| Learning | `GET /learning/dashboard`, `POST /learning/topics/:progressId/complete` |

The dashboard is a read model with no AI call. Percent complete is
`floor(100 × Σ min(verified, target) / Σ target)` over the role's skills, so proven skills
count and an unverified claim counts as 0. The next topic is the first unfinished topic of
the first unfinished path item; an item with no outline yet is unfinished. A learner
without a role sees "Not sure yet", a link to the role ranking and the Foundation path.
Response types live in `packages/shared` (`DashboardView`, `PathSummary`).

Quiz and check responses contain no answers before submission. Saved outlines and
lessons are served without calling an AI provider.

## Non-functional targets

| Target | Requirement |
|--------|-------------|
| First AI response data | under 3 s (20 consecutive requests on staging) |
| Saved lesson load | under 2 s, 0 external AI calls |
| Loading indicator | visible within 1 s |
| Whole AI request timeout | 60 s, including retries and backup, then "Try again in a moment" |
| Concurrency | ≥ 200 users, error rate < 1% (excluding intended 429s) |
| Database pooling | 0 connection-pool exhaustion errors at 200 users |
| AI quota | 30 counted AI requests per learner per rolling hour; 31st returns 429 |
| Failed provider request | 0 partial updates, 0 corrupted rows, 100% of prior records intact |
| Idempotency | repeat submissions with the same key within 5 s create 0 duplicate rows and at most 1 AI call |
| Access control | 100% of protected routes return 401 without a valid JWT and 403 for another learner's data |
| Quiz secrecy | 0 answer keys (`correct_index`, `answer`, `explanation`) in quiz-generation responses |
| Accessibility | responsive from 360 px with no horizontal overflow, keyboard operable, 0 known WCAG 2.1 AA violations; Loading / Empty / Error / Success states on every screen |
| Onboarding | 3 of 3 participants finish in under 5 minutes (Should) |
| Code quality | 100% of unit tests pass for scoring, re-testing, gaps, fit and path ordering with `AI_PROVIDER_MODE=mock`; ≥3 edge cases per function |
| Merge gate | 100% of required CI checks (lint, secret scan, mock-AI tests) pass and ≥1 peer approval |
| Browsers | latest stable Chrome, Firefox, Edge, Safari |

## Roadmap

**Phase 1 — now.** Login, onboarding, many roles, "Not sure yet", quizzes, gaps, ordered
paths, role suggestions, dashboard, AI outlines and lessons with caching and a backup
model, operations controls, and the six additive migrations. All Must requirements pass
their traceability test cases (TC-01 … TC-93); existing tests and the CI secret scan stay
green; disabled features cannot be reached.

**Phase 2 — later, after Phase 1 is stable.** Lip-synced lessons with cloned voice, live
spoken doubt answers, lesson packs, Mentor Studio, a voice bank and mentor kits, media
storage lifecycle, and the hosted edition. This code lives on the
`feat/streaming-and-lesson-packs` branch and is **kept in the repository but hidden
behind feature settings** in Phase 1 (video, voice, catalog, payments). Voice cloning
requires the speaker's recorded consent. Phase 2 needs a separate specification and a
decision on GPU hardware and hosting.

## Decisions

The SRS settles the earlier open questions. Any change to these is recorded in the SRS
change log and the traceability matrix is updated the same day.

| ID | Decision | Resolution |
|----|----------|------------|
| OD-1 | Extend existing repository or restart | Extend, with a two-day clean-checkout test in week 1 |
| OD-2 | Quiz pass mark | 60% (6 of 10) |
| OD-3 | Roles in Phase 1 | All seven, each with a seed file |
| OD-4 | Skill levels | Four levels, 0–3 |
| OD-5 | Syllabus checklist effect | Starting level only; path order unchanged |
| OD-6 | Ownership / reuse of existing code | Reuse allowed, confirmed by the senior team lead with SRS approval |
| OD-7 | Phase 2 hardware and hosting | Deferred until Phase 2 starts |
| OD-8 | Draft, cross-review and baseline dates | InternOps baseline, 30 Nov 2026 |
| OD-9 | Effect of a passed lesson check | Topic done only; only a quiz retake changes a verified level |
| OD-10 | Path order across roadmap stages | Stages are validated in seed files but do not affect ordering; the four keys in FR-B07 are used |

## Repository layout

```text
apps/
├── api/                       # Express User API (/api/v1)
│   └── src/
│       ├── config/            # env and feature settings
│       ├── db/                # pool, migration runner, seed loader
│       ├── middleware/        # auth, ownership, validation, errors, rate limits
│       ├── modules/           # auth, onboarding, roles, quiz, path, learning, admin
│       ├── ai/                # client for the Python AI service
│       └── tests/             # vitest + supertest
└── web/                       # React + TypeScript SPA
    └── src/
        ├── api/               # fetch client and TanStack Query hooks
        ├── components/        # layout, route guard, async states
        ├── hooks/             # auth helper
        ├── pages/             # login, onboarding, roles, quiz, dashboard, lesson
        └── styles/
packages/shared/src/           # domain types used by web and api
services/ai_service/           # FastAPI generation service
├── app/
│   ├── api/                   # /generate/{task}
│   ├── generation/            # validator, safety, retry orchestrator
│   ├── prompts/               # versioned prompt registry
│   ├── providers/             # Gemini, Groq, Mock behind one interface
│   ├── resources/             # editable dangerous-command and approved-site lists
│   ├── config.py
│   └── schemas.py
└── tests/                     # pytest
db/
├── migrations/                # six reversible SQL migrations
└── seeds/
    ├── roles/                 # one JSON file per role
    ├── syllabus_mapping.json
    └── foundation_skills.json
config/feature-flags.json      # video, voice, catalog, payments off
docs/                          # product flow, architecture, API contract
.github/workflows/ci.yml
Doccumnets/                    # SRS, change list and architecture diagrams
    ├── AI Mentor Change List and Work Split.docx
    ├── AI Mentor Phase 1 SRS v1.0.pdf
    └── AI Mentor Architecture/
        ├── Production Architecture.png
        ├── Purpose Logical Architecture.png
        ├── Conceptual ERD 12-sSRS tables.png
        ├── DFD level0 (context).png
        ├── DFD level1 (processes stores).png
        ├── Database Schema (grouping integrity).png
        └── Archived/          # editable Graphviz (.dot) sources
```

## Documentation index

| Document | What it contains |
|----------|------------------|
| [AI Mentor Phase 1 SRS v1.0](<Doccumnets/AI Mentor Phase 1 SRS v1.0.pdf>) | Final 76-page specification: 12 sections, requirement IDs `FR-A*`, `FR-B*`, `AI-*`, `IF-*`, `DT-*`, `NFR-*`, test cases `TC-01`–`TC-95`, traceability, release criteria, decisions, risks, appendices |
| [Change List and Work Split](<Doccumnets/AI Mentor Change List and Work Split.docx>) | Meeting decisions D-A…D-G, Phase 1 feature/status table, Phase 2 deferred features, per-section writing and review assignments, open questions |
| [Production Architecture](<Doccumnets/AI Mentor Architecture/Production Architecture.png>) | Full deployment-oriented view: presentation, modular monolith, AI content plane, data layer, cross-cutting controls |
| [Purpose Logical Architecture](<Doccumnets/AI Mentor Architecture/Purpose Logical Architecture.png>) | Five layers organised by product purpose, with the product rules note |
| [Conceptual ER Diagram](<Doccumnets/AI Mentor Architecture/Conceptual ERD 12-sSRS tables.png>) | The 12 SRS tables and their relationships |
| [DFD Level 0 — context](<Doccumnets/AI Mentor Architecture/DFD level0 (context).png>) | Learner, AI providers, and maintainer around the system boundary |
| [DFD Level 1 — processes and stores](<Doccumnets/AI Mentor Architecture/DFD level1 (processes stores).png>) | P1 profile → P2 assess → P3 career → P4 generate → P5 lesson check → P6 dashboard, with data stores D1–D5 |
| [Database schema and integrity](<Doccumnets/AI Mentor Architecture/Database Schema (grouping integrity).png>) | Table groups, keys, and implementation checks |
| [CONTRIBUTING](CONTRIBUTING.md) | Workflow, requirement ID conventions, local development, rules that are easy to break |
| [SECURITY](SECURITY.md) | Data handling, delivery controls and vulnerability reporting |
| [Product flow](docs/product-flow.md) | Learner flow diagram and product rules |
| [Architecture](docs/architecture.md) | Layer responsibilities, diagram links and boundaries |
| [API contract](docs/api-contract.md) | Routes, error contract and HTTP statuses |
| [Docker guide](docs/DOCKER.md) | Start, stop, rebuild and troubleshoot the full Compose stack |
| [AI service README](services/ai_service/README.md) | AI service layout, local run and test commands |

Editable sources for all six diagrams are in
[`Doccumnets/AI Mentor Architecture/Archived/`](<Doccumnets/AI Mentor Architecture/Archived/>).

## Team and working agreement

The Phase 1 SRS v1.0 was prepared by Dithsa Dutta (team lead), Aditi Priya (captain),
Sanjay Kumar, Sanket Subhralok Mohapatra, Shreya Jha, Vikash Kumar, Veeravenkata Satya
Srilakshmidurga Pennada, Amiksha, Omkar Gorad, and Ragavi P.

Every team member writes one SRS section and reviews a different one; reviewers comment
rather than rewrite. Every requirement has an ID, a priority (Must/Should), and a test a
tester can run. Requirements are never silently edited: after approval, changes go in
the SRS change log with date, reason, and approver, and the traceability matrix is
updated the same day. The team works in Scrumban with one-week cycles and a task board.

## Regenerating the diagrams

The PNGs are rendered from the Graphviz `.dot` files in `Archived/`. With Graphviz
installed, for example:

```powershell
dot -Tpng "Doccumnets\AI Mentor Architecture\Archived\01_full_production_architecture.dot" `
     -o "Doccumnets\AI Mentor Architecture\Production Architecture.png"
```

Repeat with `02_` … `06_` for the other diagrams. Graphviz is not installed in this
environment; the checked-in PNGs are the current rendered versions.

## License

No `LICENSE` file is present in this repository. The SRS records that reuse of the
existing code is allowed, subject to senior team lead approval; treat the documents in
this repository as internal project artefacts unless a license is added.
