# API reference

Base URL: `http://localhost:4000` locally. All routes are under `/api` except `/health`.

## Conventions

- **Success:** `{ "data": ... }`. Upload responses also carry `"summary": { "accepted", "total" }`. An upload returns 201 when at least one file is accepted, and 422 when none are.
- **Error:** `{ "error": { "code": "...", "message": "...", "details?": ... } }` with the matching HTTP status. Validation failures return 422 with the failing fields in `details`.
- **Auth:** `Authorization: Bearer <ADMIN_API_TOKEN>` acts as an administrator. Any other request acts as a reviewer, and `X-User-Email` can name that reviewer.
- **Roles:** reads are open to every caller. Project, document and review changes need `ADMIN` or `REVIEWER`. `PATCH /api/settings/ai` needs `ADMIN`.
- **Limits:** JSON bodies up to 64 KB. Uploads are capped by `MAX_UPLOAD_MB` per file and `MAX_FILES_PER_UPLOAD` per request. The API answers with rate-limit headers and a 429 when `RATE_LIMIT_PER_MINUTE` is exceeded.

> In this version, anonymous requests count as reviewers. Anyone who can reach the API can change data, so run it on a trusted network or behind real authentication.

## Routes

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | none | Liveness check. Returns `{"status":"ok"}`. |
| GET | `/api/settings` | read | Storage, AI, OCR and processing settings. Never returns secrets. |
| PATCH | `/api/settings/ai` | admin | Change global AI enablement, mode and timeout behaviour. |
| GET | `/api/projects` | read | List projects. |
| POST | `/api/projects` | write | Create a project. Body: `name`, optional `projectNumber`, `location`, `description`. |
| GET | `/api/projects/:projectId` | read | One project, including its AI mode override. |
| PATCH | `/api/projects/:projectId` | write | Set the project's AI mode (`disabled`, `fallback`, `enhanced`, or `null` for the global setting). |
| GET | `/api/projects/:projectId/documents` | read | List documents with status, type and page count. |
| POST | `/api/projects/:projectId/documents` | write | Upload one or more files as multipart field `files`. Duplicates are reported, not stored twice. |
| GET | `/api/projects/:projectId/documents/:documentId` | read | One document. |
| GET | `/api/projects/:projectId/documents/:documentId/file` | read | Download the original file. |
| POST | `/api/projects/:projectId/documents/:documentId/reprocess` | write | Queue the document again. Refused while it is queued or processing, or once reviewer corrections exist. |
| DELETE | `/api/projects/:projectId/documents/:documentId` | write | Remove a document, its stored file and its extracted values. Recorded in the audit log. |
| GET | `/api/projects/:projectId/flags` | read | Review findings. Filters: `status` (`open`, `resolved`), `severity`, `type`, `documentId`. |
| GET | `/api/projects/:projectId/flags/:flagId` | read | One finding with its candidate values and reviewer notes. |
| POST | `/api/projects/:projectId/flags/:flagId/resolve` | review | Record a decision. Body: `note` (at least 3 characters), optional `correction` (`extractedFieldId`, `correctedValue`, `reason`). |
| POST | `/api/projects/:projectId/flags/:flagId/notes` | review | Add a note without closing the finding. Body: `body`. Returns 201. |
| GET | `/api/projects/:projectId/fields` | read | Extracted values. Optional filter: `documentId`. Shows original, correction and effective value. |
| GET | `/api/projects/:projectId/activity` | read | Most recent 200 audit events. Never includes document text. |
| GET | `/api/projects/:projectId/export` | read | Export the project. Query: `format=json` (default) or `format=csv`. |

## Examples

Create a project and upload two files:

```bash
TOKEN=your-admin-token
curl -s -X POST http://localhost:4000/api/projects \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Harbourview Commercial Tower","projectNumber":"HCT-2026-014"}'

curl -s -X POST http://localhost:4000/api/projects/PROJECT_ID/documents \
  -H "Authorization: Bearer $TOKEN" \
  -F "files=@samples/documents/construction_contract.pdf" \
  -F "files=@samples/documents/purchase_order.pdf"
```

Record a decision on a finding, with a correction:

```bash
curl -s -X POST http://localhost:4000/api/projects/PROJECT_ID/flags/FLAG_ID/resolve \
  -H 'Content-Type: application/json' \
  -d '{"note":"Checked against the signed variation.","correction":{"extractedFieldId":"FIELD_ID","correctedValue":"USD 262,500.00","reason":"Signed variation"}}'
```

Download the CSV export:

```bash
curl -s -o project.csv "http://localhost:4000/api/projects/PROJECT_ID/export?format=csv"
```

The CSV keeps the original value, the correction and the effective value side by side. Cells beginning with `=`, `+`, `-` or `@` are prefixed with an apostrophe, so spreadsheets do not run them as formulas.
