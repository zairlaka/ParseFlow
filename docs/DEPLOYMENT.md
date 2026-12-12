# Deployment

ParseFlow has three parts: the web app, the API, and an optional worker. Each can run on a different host. Nothing here has been deployed from this repository yet; the steps are written from the configuration files and should be checked on your own accounts.

## Overview

| Part | Runs on | Why |
| --- | --- | --- |
| Web app (`apps/web`) | Vercel or Netlify | Static and server-rendered pages. Serverless is fine. |
| API (`apps/api`) | Any Node 24 host that keeps processes running (Render, Fly.io, Railway, a VM, a container) | Uploads, a database pool, and the in-process queue when Redis is not set. |
| Worker (`npm run worker`) | A second process on the same kind of host | Reads jobs from Redis. OCR is CPU-heavy and does not suit serverless time limits. |
| Database | Supabase or any PostgreSQL 14+ | Prisma runs against `DATABASE_URL`. |
| Redis | Any Redis 6+ (optional) | Only needed to run the worker separately. |
| Files | Local disk for development, S3 for shared hosting | Set `STORAGE_PROVIDER=s3`. |

Serverless functions cannot run OCR or the worker, and they cannot share the local disk. For that reason the API and worker are never deployed to a serverless host.

## Web app

### Vercel

1. Import the repository. Leave **Root Directory** at the repository root.
2. Vercel reads `vercel.json`: it installs with `npm ci`, builds the shared package and the web app, and serves `apps/web/.next`.
3. Set `NEXT_PUBLIC_API_URL` to the public address of the API.
4. On the API, set `FRONTEND_URL` to the Vercel address so CORS accepts it.

### Netlify

1. Import the repository. `netlify.toml` runs the build from the root and uses `@netlify/plugin-nextjs`.
2. Set `NEXT_PUBLIC_API_URL` in the site's environment variables.
3. Set `FRONTEND_URL` on the API to the Netlify address.

## API

Build and start:

```bash
npm ci
npm run shared:build
npm run build -w @parseflow/api
npm run db:migrate          # applies migrations against DATABASE_URL
npm run start -w @parseflow/api
```

Set `NODE_ENV=production`, `PORT` (the host usually provides it), `DATABASE_URL`, `FRONTEND_URL`, `ADMIN_API_TOKEN` (generate with `openssl rand -hex 32`), and the storage and AI settings you need. Keep `.env` out of the image; set variables in the host's dashboard.

Check that the API answers at `/health` before you point the web app at it.

## Worker

The worker is needed only when `REDIS_URL` is set. Without Redis, the API processes documents itself.

```bash
REDIS_URL=redis://... DATABASE_URL=... npm run worker
```

- Run it with the same `DATABASE_URL`, `STORAGE_PROVIDER` and storage settings as the API, so it can read the uploaded files.
- It processes two jobs at a time and shuts down cleanly on `SIGTERM` or `SIGINT`. Give it time to finish the current job before the host stops it.
- On startup it re-queues any job left in an unfinished state, so a crash does not lose documents.
- Failed jobs log the job ID only, never document text.

Scale by running more worker processes. They share the same Redis queue.

## Database

### Supabase

1. Create a project and copy the **Session pooler** connection string from the dashboard into `DATABASE_URL`.
2. Run `npm run db:migrate` once from a machine that can reach it. `prisma migrate deploy` applies only the migrations not yet applied.
3. Keep the connection string in the host's secret store, never in the repository.

### Local PostgreSQL

Use `postgresql://USER@localhost:5432/parseflow_dev`. Create the database first.

## Files on S3

Set `STORAGE_PROVIDER=s3`, `AWS_REGION`, `AWS_S3_BUCKET`, and either the key pair or the default AWS credential chain (for example an instance role). Do not commit keys.

Grant only what ParseFlow uses. Replace `YOUR-BUCKET` with your bucket name, and scope it to one prefix if you can:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::YOUR-BUCKET/parseflow/*"
    },
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::YOUR-BUCKET",
      "Condition": { "StringLike": { "s3:prefix": ["parseflow/*"] } }
    }
  ]
}
```

Block public access on the bucket. Originals are served through the API, not through public links.

## Checklist before going live

- [ ] `ADMIN_API_TOKEN` is set to a random value and is not the example value.
- [ ] `FRONTEND_URL` matches the web app's address exactly.
- [ ] `AI_ENABLED` is `false` until you have a server-side key and have read the AI section of the design document.
- [ ] Migrations have been applied to the production database.
- [ ] The S3 bucket blocks public access, and its policy is limited as above.
- [ ] `npm run worker` is running if `REDIS_URL` is set. Otherwise, do not set it.
- [ ] You have run the sample documents through the deployed app and compared the results with `samples/README.md`.
