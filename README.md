# ParseFlow: Construction Document Intelligence

ParseFlow reads the documents a construction project generates (contracts, subcontract agreements, purchase orders, invoices, budgets, material schedules, site reports, specifications and scans), pulls out the key values, and checks them against each other. It flags what is missing, what disagrees between documents, and what needs a second look. A person makes every decision. The app never picks a winning value on its own.

![Project overview](docs/screenshots/project-overview.jpg)

## What it does

- **Upload** several documents at once (PDF, DOCX, PNG, JPG, TIFF). Each file is checked by its content, not its name, and exact duplicates are detected with SHA-256.
- **Read** digital text directly, and run OCR only on scanned pages. OCR confidence is stored separately from field confidence.
- **Extract** values with deterministic rules: label patterns and header-driven tables, normalised into money, dates, percentages, quantities and company names.
- **Check** across documents: missing values, conflicts, invalid values, low-confidence readings, possible duplicate invoices, currency and unit mismatches, and date inconsistencies. Currencies are never converted, and the app never selects a winner between values.
- **Review**: a reviewer records a decision with a note, optionally correcting a value. The original extraction is kept beside the correction, and every change is written to an audit trail.
- **Export** the results as JSON or CSV. Original, corrected and effective values appear side by side. Cells that start with `=`, `+`, `-` or `@` are prefixed so spreadsheets do not run them as formulas.
- **Optional AI** (Gemini). It only fills values the rules did not find, and it is off unless a server key is set. Every AI value is marked for review, and its quotes must appear word for word on the page it cites.

Start with [samples/README.md](samples/README.md) to see what the sample documents should produce, and [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md) for how it is built.

## Quick start (local)

For the full guide, with every command, see [docs/RUNNING.md](docs/RUNNING.md).


You need Node.js 24 (see `.nvmrc`), PostgreSQL (the development setup used PostgreSQL 17), and, optionally, Redis and Tesseract.

```bash
# 1. Install Node 24 with nvm, then use it in this folder
nvm install 24 && nvm use

# 2. Install dependencies for every workspace
npm ci

# 3. Configure the environment
cp .env.example .env
#    Edit DATABASE_URL to point at your PostgreSQL database.
#    Leave REDIS_URL empty to process documents in the API process (no Redis needed).

# 4. Create the local database and apply the migrations
createdb parseflow_dev          # the default DATABASE_URL in .env.example
npm run db:migrate

# 5. Start the API (port 4000) and the web app (port 3000)
npm run dev
```

Open http://localhost:3000. Create a project, then upload the files in `samples/documents/`. Processing takes a few seconds per document.

If port 3000 is already in use, start the web app on another port and point the API's CORS setting at it:

```bash
# In one terminal, the API (keep FRONTEND_URL set to match):
FRONTEND_URL=http://localhost:3100 npm run dev -w @parseflow/api
# In another, the web app:
cd apps/web && npx next dev -p 3100
```

### Generate the sample documents

The sample files are committed, but you can rebuild them:

```bash
npm run samples:generate
```

### Run the tests

```bash
npm run typecheck
npm run lint
npm test          # API: unit, database and HTTP tests (needs PostgreSQL, see .env.example)
npm run test:web  # web: component and unit tests
npm run build     # production builds for the API and the web app
```

The tests never call Gemini, S3 or any other paid service. Those are replaced with fakes. Redis round-trip tests run only when `TEST_REDIS_URL` is set.

## Commands

Run every command from the repository root unless noted.

| Command | What it does |
| --- | --- |
| `npm ci` | Install all workspace dependencies. Use Node 24 (`nvm use`). |
| `npm run dev` | Start the API on port 4000 and the web app on port 3000. |
| `npm run worker` | Start the background worker. Needs `REDIS_URL`. |
| `npm run db:migrate` | Apply pending migrations to `DATABASE_URL` (`prisma migrate deploy`). Use this for existing databases. |
| `npm run db:migrate:dev` | Create and apply a new migration after you change `prisma/schema.prisma` (`prisma migrate dev`). |
| `npx prisma migrate status` | Show which migrations have been applied. |
| `npm run samples:generate` | Rebuild the sample documents in `samples/documents/`. |
| `npm run typecheck` | Typecheck the shared package, the API and the web app. |
| `npm run lint` | Lint the whole repository. |
| `npm test` | API tests (needs PostgreSQL, see below). |
| `npm run test:web` | Web tests. No database needed. |
| `npm run build` | Production builds of the shared package, the API and the web app. |
| `npm run dev -w @parseflow/api` | API only, with reload on change. |
| `npm run start -w @parseflow/api` | Run the built API (`npm run build` first). |

### Migrations

- A new database: `createdb parseflow_dev`, then `npm run db:migrate`.
- After editing `prisma/schema.prisma`: `npm run db:migrate:dev -- --name short_description`. This creates a migration file you commit with the change.
- Production or shared databases: only `npm run db:migrate`. Never run `prisma migrate reset` against them. It drops all data.
- Tests use a separate database (`TEST_DATABASE_URL`, default `parseflow_test`). Create it with `createdb parseflow_test`. Test runs reset that database and never touch `parseflow_dev`.

### Tests against real services

```bash
createdb parseflow_test
TEST_REDIS_URL=redis://localhost:6379/15 npm test   # Redis round trip; omit to skip it
```

Use a Redis database number reserved for tests, not the one your other projects use.

## Redis and other projects

Redis is optional. When you set `REDIS_URL`, ParseFlow protects the data it shares with other projects in three ways:

- **Key prefix.** Every ParseFlow key starts with `parseflow:` (for example `parseflow:parseflow-processing:wait`). BullMQ's default prefix, `bull`, is not used, so no other BullMQ project's keys can be read or changed by ParseFlow.
- **Own database number.** Redis has numbered databases. Give ParseFlow one that nothing else uses, for example `REDIS_URL=redis://localhost:6379/5`. Check what is in a database before you use it: `redis-cli -n 5 dbsize`.
- **No flushing.** Do not run `FLUSHDB` or `FLUSHALL` on the shared server. To clear only ParseFlow's queue, delete keys matching `parseflow:*` in its database number.

Without `REDIS_URL`, ParseFlow uses no Redis at all.

## Configuration

Everything is set in `.env` (git-ignored). `.env.example` lists every variable with a safe default and explains it. The ones you will most likely change:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (local or Supabase). |
| `FRONTEND_URL` | Origin the API accepts in CORS. Must match the web app's address. |
| `REDIS_URL` | Empty: sequential in-process processing. Set: a BullMQ queue, drained by `npm run worker`. |
| `AI_ENABLED`, `AI_MODE`, `GEMINI_API_KEY` | Optional AI. Leave `AI_ENABLED=false` to run rules only. The key stays on the server. |
| `ADMIN_API_TOKEN` | Needed to change global AI settings. Create one with `openssl rand -hex 32`. |
| `STORAGE_PROVIDER` | `local` (default) or `s3`. |
| `MAX_UPLOAD_MB`, `MAX_FILES_PER_UPLOAD` | Upload limits enforced by the server. |

Secrets never reach the browser. Only `NEXT_PUBLIC_API_URL` is public.

## Using the app

- **Projects**: create a project, then open it.
- **Documents**: upload files, watch their status, open the original, or reprocess a document (not allowed while it has reviewer corrections).
- **Extracted data**: every value with its source document, page, confidence and validation status.
- **Review findings**: open a finding, compare the values found, and record a decision. Use "Add note only" to keep a finding open while you check something.
- **Activity**: uploads, decisions, exports and automatic closures.
- **Settings**: enter the administrator token for this browser tab to change AI settings. The token is kept in session storage, is never shown again, and is cleared when the tab closes.

### Access control

This version has demonstration-grade access control. A request with `Authorization: Bearer <ADMIN_API_TOKEN>` acts as an administrator. Other requests act as a reviewer, and the `X-User-Email` header names the reviewer. Treat it as a placeholder for real sign-in before exposing the app outside a trusted network.

## Troubleshooting

- **"Port 3000 is already in use"**: another app is listening. Start the web app on another port (see Quick start).
- **Upload refused for a large batch**: `MAX_FILES_PER_UPLOAD` (default 10) applies per request, so a batch of 13 files is refused. Upload in smaller batches.
- **Document note: "OCRia-nano is not installed, so Tesseract was used"**: this is a note, not an error. Install the preferred engine with `npx lit models pull ocria-nano`, or install Tesseract (`brew install tesseract`) for the fallback. The document still processes.
- **Document marked "Needs review" with no obvious problem**: open the document. Scanned pages with unreadable text are flagged so a person checks them.
- **Settings say AI is unavailable**: AI needs `GEMINI_API_KEY` on the server and `AI_ENABLED=true`. The settings page shows the reason.
- **Requests fail with a CORS error**: `FRONTEND_URL` does not match the address you opened the web app on.
- **Prisma or `npm ci` fails on an older Node**: use Node 24 (`nvm use`). The engines field in `package.json` enforces this.

## Known limits

- OCR quality depends on the scan. In the sample run, Tesseract read a steel quantity of 14.5 t as 15 t. ParseFlow surfaced this as a conflict between two documents rather than hiding it, but it cannot catch a misread that appears only once.
- Classification uses document headings. One scanned contract page in the samples was not classified, so it contributes its values without a document type.
- AI extraction is implemented and tested with a fake provider. It has not been run against a live Gemini key in this repository.
- Access control is demonstration-grade (see above).
- Serverless hosts cannot run OCR or the worker. Host the API and worker on a Node host (see `docs/DEPLOYMENT.md`).

## Documentation

- [samples/README.md](samples/README.md): the sample dataset and the findings it should produce
- [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md): architecture, data model, pipeline and trade-offs
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): web, API, worker, database, and S3 setup
- [docs/RUNNING.md](docs/RUNNING.md): running the project locally, step by step
- [docs/API.md](docs/API.md): every route, its role and examples
