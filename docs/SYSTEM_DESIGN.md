# System design

ParseFlow reads construction documents, extracts their key values, checks them against each other, and leaves every decision to a person. This note records what we built, why, and what we would choose instead under different conditions.

## Shape of the system

```mermaid
flowchart LR
  UI[Next.js web app] -- JSON --> API[Express API]
  API --> DB[(PostgreSQL)]
  API --> FILES[(Local disk or S3)]
  API -- jobs --> Q[(Redis, optional)]
  Q --> W[Worker]
  API -. no Redis: same process .-> P[Pipeline]
  W --> P
  P --> DB
  P -. missing fields only .-> AI[Gemini, optional]
```

One API process owns the rules and the database. The pipeline is the same code whether it runs in the API process or in a worker.

## Decisions

### 1. Modular monolith, not microservices

- **What:** one API and one PostgreSQL database, with modules for parsing, extraction, conflicts, AI, review and exports. A shared package holds the Zod contracts used by both the API and the web app.
- **Why:** review decisions, corrections and the audit trail must commit together. A single database makes that a transaction rather than a distributed workflow. A team this size gains nothing from service boundaries.
- **Alternative:** separate services per module, each with its own store.
- **When that alternative fits:** when extraction or OCR needs to scale independently of the review API, or when separate teams own the modules. Extract the pipeline first, because it is already isolated behind a queue.

### 2. Rules first, AI only for gaps

- **What:** label patterns and header-driven table extraction run first. Values are normalised and validated. Gemini, when enabled, is asked only for required fields the rules did not find. Its answer is accepted only if the quoted value appears word for word on the cited page. AI values are stored with a confidence cap, so they always reach review.
- **Why:** rules are repeatable, testable with exact expectations, and explainable to a reviewer ("this came from label X on page 2"). AI fills gaps and cannot overwrite a rule-based value.
- **Alternative:** send whole documents to an LLM and accept its structured output.
- **When that alternative fits:** when document layouts vary too much for rules to keep up, and the cost of a wrong value is low. Even then, keep page-level verification and human review.

### 3. Deterministic conflict detection, no automatic winner

- **What:** a pure function over extracted rows raises findings for disagreements, missing values, invalid values and weak readings. It never chooses between values, and it never converts currencies.
- **Why:** choosing a winner is a professional judgement, and a silent choice is worse than a visible disagreement. A pure function is also easy to test and to re-run.
- **Alternative:** ask a model to adjudicate conflicts and propose a resolved value.
- **When that alternative fits:** for low-stakes triage, such as ranking which findings to look at first. It should suggest, not decide.

### 4. Processing: in-process by default, BullMQ and a worker optionally

- **What:** without `REDIS_URL`, the API processes documents one at a time in its own process. With Redis, a BullMQ queue feeds a separate `npm run worker`. Both use the same pipeline and the same retry rules.
- **Why:** a single user can run the whole system with no extra services. A worker is only added when OCR load or upload volume makes it worthwhile.
- **Alternative:** a managed queue (SQS, Cloud Tasks) or a durable workflow engine (Temporal).
- **When that alternative fits:** a managed queue suits a serverless or AWS-only deployment. A workflow engine suits long multi-step approvals that outlive a single job. Either would replace the queue adapter, not the pipeline.

### 5. OCR: a local engine, not a cloud document service

- **What:** digital text is read directly (PDF.js, Mammoth for Word). OCR runs only on pages with no usable text, through LiteParse with OCRia-nano when installed and Tesseract otherwise. The engine used for each page is recorded.
- **Why:** documents stay on infrastructure we control, there is no per-page cost, and the system works offline. The trade-off is accuracy on poor scans, which the checks surface as conflicts.
- **Alternative:** Azure Document Intelligence, Google Document AI or Amazon Textract.
- **When that alternative fits:** when scan quality is poor and accuracy matters more than data residency, or when volumes are high enough that managed pricing beats running OCR workers.

### 6. Originals are never edited

- **What:** reviewer corrections are separate rows linked to the original extraction. Exports show the original, the correction and the effective value side by side. Every decision goes to an audit table.
- **Why:** a reviewer must be able to show what the document said and what was decided about it. Overwriting values loses that.
- **Alternative:** full event sourcing, where state is rebuilt from an event log.
- **When that alternative fits:** when many systems need to replay history or project it differently. For one review workflow, the current design is simpler and gives the same evidence.

### 7. Storage behind an interface

- **What:** a storage provider interface with local disk for development and S3 for shared hosting. Files get generated names, and the API serves originals.
- **Why:** the rest of the code does not care where bytes live. Switching is configuration.
- **Alternative:** store file contents in PostgreSQL.
- **When that alternative fits:** only for small volumes where backup simplicity outweighs database size and cost.

### 8. Frontend and data access

- **What:** Next.js App Router with TanStack Query, React Hook Form and Zod. Prisma 7 on PostgreSQL.
- **Why:** the app is a data-heavy internal tool, so client-side caching, forms with validation, and a typed database layer give the most with the least code.
- **Alternatives:** a plain React SPA with its own routing; Drizzle or raw SQL instead of Prisma.
- **When those alternatives fit:** a SPA if the app ever needs no server rendering at all; Drizzle or raw SQL if query performance tuning becomes central and the ORM gets in the way.

### 9. Access control is a placeholder

- **What:** a static administrator token for settings, and a reviewer header for everything else. The checks live in one access policy module.
- **Why:** it is enough for a trusted network and for testing the permission rules. The policy module is the only thing that changes when real sign-in arrives.
- **Alternative:** a managed identity provider (Auth.js, Clerk, Supabase Auth).
- **When that alternative fits:** before the app is reachable outside a trusted network. This is the first thing to replace.

## What we would revisit at scale

- Move OCR and extraction into their own worker pool, with per-page queues.
- Replace the demonstration access model with real sign-in and per-project roles.
- Add a notes field for OCR and parser messages, separate from errors.
- Re-evaluate managed document AI once sample volumes and scan quality are known.

## Known limits

- Accuracy on poor scans depends on OCR. The checks surface a misread as a conflict, but cannot catch one that appears in only one document.
- Classification relies on headings, so an unlabelled scan stays unclassified.
- Only fields in the registry are extracted.
- AI is tested against a fake provider. It has not been run against a live key.
- `fallbackOnTimeout` is stored but does not yet change behaviour.
