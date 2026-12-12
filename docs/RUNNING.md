# Running ParseFlow

This guide takes you from a clean checkout to a working app, then covers day-to-day commands, stopping, resetting and troubleshooting. Every command is run from the repository root unless it says otherwise.

## 1. Prerequisites

| Tool | Version | Check | Needed for |
| --- | --- | --- | --- |
| Node.js | 24 (see `.nvmrc`) | `node -v` | Everything |
| npm | Ships with Node | `npm -v` | Everything |
| PostgreSQL | 14 or later (tested with 17) | `psql --version` | The database |
| Redis | 6 or later | `redis-cli ping` returns `PONG` | Optional: background worker |
| Tesseract | Any recent version | `tesseract --version` | Optional: OCR fallback for scanned pages |

Install Node 24 with nvm, then switch to it in this folder:

```bash
nvm install 24
nvm use          # reads .nvmrc
```

On macOS with Homebrew:

```bash
brew install postgresql@17 && brew services start postgresql@17
brew install redis && brew services start redis     # optional
brew install tesseract                              # optional
```

## 2. First-time setup

```bash
npm ci                              # install every workspace's dependencies
cp .env.example .env                # create your local settings (git-ignored)
createdb parseflow_dev              # create the database named in DATABASE_URL
npm run db:migrate                  # create the tables
npm run samples:generate            # optional: rebuild the sample documents
```

Open `.env` and check two values:

- `DATABASE_URL`: the default is `postgresql://localhost:5432/parseflow_dev`, which works on a default local PostgreSQL install. If your server needs a login, use `postgresql://USER:PASSWORD@localhost:5432/parseflow_dev`.
- `REDIS_URL`: leave it empty unless you want the background worker. If you do, see section 5.

Leave `AI_ENABLED=false` for now. The app works fully without AI.

## 3. Start the app

You need two terminals: one for the API, one for the web app.

```bash
# Terminal 1: API on http://localhost:4000
npm run dev -w @parseflow/api

# Terminal 2: web app on http://localhost:3000
npm run dev -w @parseflow/web
```

Or start both with one command:

```bash
npm run dev
```

`npm run dev` builds the shared package first, then starts both servers from one terminal. Its API process runs in the background, so `Ctrl+C` stops only the web app. To stop the API, run `pkill -f "tsx watch src/server.ts"`. Two terminals, as above, avoid this.

Then check that both are up:

```bash
curl http://localhost:4000/health      # {"status":"ok"}
curl -I http://localhost:3000          # HTTP/1.1 200 OK
```

Open http://localhost:3000.

## 4. Try it with the sample documents

1. In the web app, go to **Projects** and create one, for example "Harbourview Commercial Tower" with project number `HCT-2026-014`.
2. Open the project, go to **Documents**, and drop in the files from `samples/documents/`. The API accepts at most `MAX_FILES_PER_UPLOAD` files per request (10 by default), so upload in batches of 10 or fewer.
3. Wait until no document is `queued` or `processing`.
4. Open **Review findings**. You should see the findings listed in `samples/README.md`.

The same steps from the command line, with the admin token from `ADMIN_API_TOKEN` (see `docs/API.md`):

```bash
TOKEN=your-admin-token
PID=$(curl -s -X POST http://localhost:4000/api/projects \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Harbourview Commercial Tower","projectNumber":"HCT-2026-014"}' \
  | node -p 'JSON.parse(require("fs").readFileSync(0)).data.id')

curl -s -X POST "http://localhost:4000/api/projects/$PID/documents" \
  -H "Authorization: Bearer $TOKEN" \
  -F "files=@samples/documents/construction_contract.pdf" \
  -F "files=@samples/documents/purchase_order.pdf"

curl -s "http://localhost:4000/api/projects/$PID/flags?status=open"
```

## 5. Optional: background worker

Without Redis, the API processes documents itself, one at a time. That is enough for one person. Add Redis and a worker to process documents in parallel and keep processing when the API restarts.

```bash
# .env
REDIS_URL=redis://localhost:6379/5   # a database number that no other project uses

# Terminal 3: the worker
npm run worker
```

Start the API after setting `REDIS_URL`, so it hands jobs to the queue. You should see `worker_started` in the worker's output. Run more workers to process more documents at once. They share the same queue.

Keys are prefixed with `parseflow:`, so they do not clash with other projects on the same Redis. To check the queue:

```bash
redis-cli -n 5 --scan --pattern 'parseflow:*' | head
```

## 6. Database commands

| Task | Command |
| --- | --- |
| Create the database | `createdb parseflow_dev` |
| Apply pending migrations | `npm run db:migrate` |
| See migration status | `npx prisma migrate status` |
| Create a migration after changing `prisma/schema.prisma` | `npm run db:migrate:dev -- --name short_description` |
| Browse the data | `npx prisma studio` |

Never run `prisma migrate reset` on a database you want to keep, because it drops all data.

## 7. Everyday commands

| Task | Command |
| --- | --- |
| Run the API with reload on change | `npm run dev -w @parseflow/api` |
| Run the web app with reload on change | `npm run dev -w @parseflow/web` |
| Run the worker | `npm run worker` |
| Typecheck everything | `npm run typecheck` |
| Lint everything | `npm run lint` |
| Build for production | `npm run build` |
| Run the built API | `npm run start -w @parseflow/api` (after `npm run build`) |
| Run the built web app | `npm run start -w @parseflow/web` (after `npm run build`) |
| Rebuild sample documents | `npm run samples:generate` |

## 8. Tests

```bash
createdb parseflow_test             # tests use this database, never parseflow_dev
npm test                            # API tests
npm run test:web                    # web tests (no database needed)
```

To include the Redis round trip, point the tests at a Redis database number reserved for tests:

```bash
TEST_REDIS_URL=redis://localhost:6379/15 npm test
```

Without `TEST_REDIS_URL`, that one test is skipped and the rest run normally.

## 9. Stopping and resetting

- **Stop a server:** press `Ctrl+C` in its terminal.
- **Clear the local queue:** `redis-cli -n 5 --scan --pattern 'parseflow:*' | xargs redis-cli -n 5 del` (only ParseFlow's keys).
- **Delete uploaded files:** remove the local storage folder named by `LOCAL_STORAGE_PATH` (default `./uploads`). This deletes the originals, so the database rows will point to missing files. Use it only with the database reset below.
- **Start from an empty database:** this deletes all projects and documents, so run it only for local data you can lose:

  ```bash
  dropdb parseflow_dev && createdb parseflow_dev && npm run db:migrate
  ```

## 10. Ports

| Service | Default | Change it with |
| --- | --- | --- |
| API | 4000 | `PORT` in `.env` |
| Web app | 3000 | `npx next dev -p 3100` from `apps/web` |

If you move the web app, set `FRONTEND_URL` in `.env` to the new address, for example `http://localhost:3100`, and restart the API. Otherwise the browser's requests are blocked by CORS.

## 11. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Port 3000 is already in use` | Another app is using the port. Start the web app on 3100 (see section 10). |
| `DATABASE_URL is required` or a connection error | Check `.env`. Confirm PostgreSQL is running (`pg_isready`) and the database exists (`createdb parseflow_dev`). |
| `Invalid configuration:` followed by a list on startup | Each line names a setting that is missing or wrong. Fix it in `.env` and restart. |
| `The database schema is not up to date` or tables are missing | Run `npm run db:migrate`. |
| Browser shows a network error or CORS error | The API is not running, or `FRONTEND_URL` does not match the address in the browser. |
| Documents stay `queued` | With `REDIS_URL` set, start `npm run worker`. Without it, check the API terminal for errors. |
| `OCRia-nano is not installed` on a document | This is a note, not an error. Run `npx lit models pull ocria-nano` for the preferred OCR engine, or install Tesseract. |
| Settings say AI is unavailable | Set `GEMINI_API_KEY` and `AI_ENABLED=true` on the server, then restart the API. |
| Node version errors on install | Run `nvm use 24` and try `npm ci` again. |

For more, see the troubleshooting section in the README.
