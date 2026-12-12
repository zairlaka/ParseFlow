# System design

ParseFlow is a modular monolith in an npm workspaces monorepo. One API process owns the database and the business rules. A web app talks to it over HTTP. Document processing runs either in the API process (default) or in a separate worker fed by Redis.

## Components

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js web app<br/>TanStack Query, React Hook Form]
  end
  subgraph Server[Node.js 24]
    API[Express 5 API<br/>routes, access policy, rate limits]
    PIPE[Document pipeline<br/>parse, OCR, extract, check]
    WORKER[Worker process<br/>npm run worker]
  end
  DB[(PostgreSQL<br/>Prisma 7)]
  REDIS[(Redis<br/>BullMQ, optional)]
  STORE[(File storage<br/>local disk or S3)]
  GEM[Gemini API<br/>optional, server-side only]

  UI -- JSON over HTTPS --> API
  API --> DB
  API --> STORE
  API -- enqueue --> REDIS
  REDIS -- jobs --> WORKER
  API -. in-process queue when REDIS_URL is empty .-> PIPE
  WORKER --> PIPE
  PIPE --> DB
  PIPE --> STORE
  PIPE -. only fills missing fields .-> GEM
```

### Packages

| Path | Role |
| --- | --- |
| `packages/shared` | Zod schemas and the field registry. The API and the web app both validate against these, so the contract is checked at both ends. |
| `apps/api` | Express routes, the parsing and extraction modules, the conflict engine, AI enrichment, review, exports, and the worker entry point. |
| `apps/web` | Next.js App Router pages and the components for the project workspace, review dialog and settings. |
| `prisma` | Schema and migrations. |
| `samples` | Generator for the sample documents, the expected results, and the README that explains them. |

## Document lifecycle

```mermaid
stateDiagram-v2
  [*] --> uploaded
  uploaded --> queued: accepted by the API
  queued --> processing: worker or in-process queue picks it up
  processing --> completed: text read, no findings
  processing --> completed_with_warnings: text read, parser or OCR notes
  processing --> needs_review: findings raised for this document
  processing --> failed: parser error after retries
  completed_with_warnings --> needs_review: findings raised
  completed --> needs_review: findings raised later by another document
  needs_review --> completed: all findings for this document closed
  failed --> queued: reprocess requested
  needs_review --> queued: reprocess requested (no corrections yet)
```

A document with no readable text is never moved to `completed`. It stays in `needs_review`, so a blank scan cannot look clean.

## Processing sequence

```mermaid
sequenceDiagram
  participant R as Reviewer (browser)
  participant A as API
  participant S as Storage
  participant Q as Queue
  participant P as Pipeline
  participant D as Database
  R->>A: POST documents (multipart, max N files)
  A->>A: check type by content, size, SHA-256 duplicate
  A->>S: store original under a generated name
  A->>D: document (uploaded) + processing job (queued)
  A->>Q: enqueue job
  A-->>R: per-file outcome (accepted, duplicate, rejected)
  Q->>P: run job
  P->>P: parse text per page, OCR only where text is missing or unreadable
  P->>D: pages, parser name, OCR engine, page count
  P->>P: extract fields by rules, classify by heading
  P->>D: fields (method rule) and project-level conflict check
  opt AI enabled and project allows it
    P->>P: AI call for still-missing fields only
    P->>P: verify each AI value on its cited page
    P->>D: accepted AI fields (method ai, confidence capped at 0.6)
  end
  P->>D: findings (upsert by dedupe key), document statuses, audit
```

The AI step runs after the rules and can never fail processing. Its failures are logged with an error code and no document content.

## Extraction and checking

1. **Parse.** Digital PDFs use PDF.js text. Word files use Mammoth. Images and scanned pages go through LiteParse with OCRia-nano when its model is installed, and Tesseract otherwise. The engine used for each page is recorded.
2. **Classify.** Document type comes from heading lines only, so a sentence in the body cannot change it.
3. **Extract.** Each field has label patterns. Tables are read by their header row and tolerate OCR spacing. Values are normalised (money keeps its currency, dates accept several formats, quantities keep their unit).
4. **Scope.** Some fields only make sense for one kind of document. A subcontract's retention and payment terms are stored under the subject `subcontract`, so they do not clash with the main contract's terms.
5. **Check.** The conflict engine is a pure function of the extracted rows. It groups values by field and subject, and raises a finding when values disagree, when a required value is missing, when a value is invalid, or when a reading is weak. It never chooses between values. Currencies are compared only when they match, and no exchange rate is applied.
6. **Stabilise.** A finding has a fingerprint built from document, page and normalised value, but not row IDs. Re-running extraction does not reopen a finding that was resolved, unless its evidence has really changed. A finding whose evidence disappears is closed with an audit entry.

## Review and corrections

- Original extractions are never edited. A correction is a separate row linked to the original, with a reason.
- A decision needs a note of at least three characters. Optionally the reviewer picks one of the values found and corrects it. The API checks the corrected value against the field's validator.
- Every decision, correction, export and automatic closure is written to the audit log. The log stores the action, the actor and the entity, never the document text.

## Data model (summary)

```mermaid
erDiagram
  PROJECT ||--o{ DOCUMENT : contains
  DOCUMENT ||--o{ PROCESSING_JOB : has
  DOCUMENT ||--o{ DOCUMENT_PAGE : has
  DOCUMENT ||--o{ EXTRACTED_FIELD : yields
  PROJECT ||--o{ REVIEW_FLAG : raises
  REVIEW_FLAG }o--o{ EXTRACTED_FIELD : cites
  EXTRACTED_FIELD ||--o| FIELD_CORRECTION : corrected_by
  REVIEW_FLAG ||--o{ REVIEW_NOTE : has
  PROJECT ||--o{ AUDIT_EVENT : records
  DOCUMENT ||--o{ AI_PROCESSING_LOG : logs
```

Migrations are in `prisma/migrations`: the initial schema, then one that adds the subject of an extracted value and the OCR confidence.

## Trade-offs

- **Rules first, AI second.** Rules are predictable, explainable and cheap, and their output can be tested exactly. AI only fills gaps, so a model cannot silently replace a value the rules found. The cost is that unusual wording needs a new rule.
- **Deterministic conflicts.** The engine is not asked to judge which document is right. A reviewer decides, and the system records that decision. The cost is that some findings are noise a person must close.
- **Modular monolith.** One deployable API keeps transactions and the audit trail simple. Extraction modules are separate, so they can move into their own service if load demands it.
- **Optional queue.** With no Redis, documents run in the API process, one at a time. That suits a single user. With Redis, a separate worker processes jobs in parallel and survives API restarts. Both use the same pipeline code.
- **Storage behind an interface.** The local disk provider serves development. The S3 provider is tested with a mock client; it has not been run against a live bucket in this repository.
- **Raw text kept beside normalised values.** Each extracted value keeps the wording it was read from, and its normalised form is stored as JSON next to it. A reviewer can always see what the document said.
- **Demonstration-grade access.** A static administrator token and a reviewer header are enough for a trusted network. They are isolated in middleware so real sign-in can replace them without changing the routes.

## Security notes

- Uploaded content is treated as untrusted. Types are checked by content. Stored file names are generated, and original names are kept only as text.
- The AI prompt wraps document text in delimiters and tells the model to ignore instructions inside it. The response must be strict JSON within size limits, and each value must appear word for word on the cited page. Anything else is discarded and logged.
- Secrets stay on the server. The web app receives only `NEXT_PUBLIC_API_URL`.
- Rate limits apply to the whole API, with a stricter limit on settings endpoints.

## Known limitations

- Scanned pages depend on OCR quality. The sample run showed one misread number, which surfaced as a conflict.
- Classification relies on headings. A scan without a readable heading is left unclassified.
- Findings and extraction cover the field registry only. A value not in the registry is not extracted.
- No AI conflict resolution or classification exists. Conflicts stay deterministic by design.
- The `fallbackOnTimeout` setting is stored, but the pipeline does not yet change behaviour based on it.
