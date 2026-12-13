# Hosting ParseFlow for free, step by step

This guide chooses a host for ParseFlow's three parts (web app, API, database) and the file store, with a free option for each and the reasons. It does not use AWS.

Free tiers change often. The limits quoted here came from public pages checked in December 2026, and some sources disagreed. Check each provider's pricing page before you sign up, and check the figures marked **verify**.

## What ParseFlow needs

| Need | Why | Can serverless (Vercel, Netlify) do it? |
| --- | --- | --- |
| Web app | Next.js pages | Yes |
| API | Uploads, review, exports | No. It must stay running. |
| OCR | Tesseract and optionally the OCRia model read scanned pages. CPU-heavy. | No |
| Uploaded files | Originals are kept and served by the API | Only with an external store |
| PostgreSQL | All project data | Yes, as a hosted database |
| Redis and a worker | Only when several API instances share a queue | Not needed for one server |

The simplest correct setup keeps the API, OCR and uploads on one machine that stays on. Redis and a separate worker are not needed, because the API runs jobs in its own process by default.

## The options

### Option A (recommended): one free Oracle Cloud server

Run the API, PostgreSQL, OCR and uploads on one Oracle Cloud Always Free virtual machine. Host the web app on Vercel's free plan.

- **Why:** the machine keeps its disk, so uploads persist. OCR runs. It needs no AWS, no Redis and no separate worker. Everything stays in one place you control.
- **Costs:** free while you stay inside Always Free limits. Oracle has reported a cut to the free Arm compute allowance in 2026. **Verify** the current limits on Oracle's *Always Free resources* page before you create the machine, and choose a size inside them.
- **Watch for:** Oracle asks for a payment card to confirm identity. Idle free machines can be reclaimed, so check it still runs. You run the server yourself: updates and backups are your job.

### Option B: no server to manage, with limits

Web app on Vercel, API on Render's free web service, PostgreSQL on Supabase's free plan, and files in Cloudflare R2's free tier.

- **Render free:** no persistent disk, so uploaded files are lost on restart, which is why files must go to R2. It sleeps after 15 minutes without traffic, so the first request is slow. Free Render PostgreSQL expires after 30 days, so use Supabase instead. **Verify** the memory limit: OCR may not fit.
- **Supabase free:** the database is limited to 0.5 GB per active project, and a project pauses after a week of low activity.
- **Cloudflare R2 free:** 10 GB of storage each month, with no charge for egress. R2 is S3-compatible, but ParseFlow's S3 adapter does not yet accept a custom endpoint, so this option needs a small code change first. **Not built yet.**

### Not recommended

- **Vercel or Netlify for the API.** Serverless functions cannot run OCR or keep uploaded files.
- **Upstash Redis.** Not needed for one server. Add it only if you run a separate worker.

## Option A, step by step

### 1. Create the Oracle machine

1. Create an Oracle Cloud account and choose a home region close to your team. You cannot change it later.
2. Open **Compute → Instances → Create instance**.
3. Image: **Canonical Ubuntu 24.04**. Shape: **VM.Standard.A1.Flex** (Arm). Set the CPU and memory inside the current Always Free limit.
4. Boot volume: 50 GB. Uploaded files will live on this disk too, so give it room.
5. Add your SSH public key. Keep the private key.
6. Under networking, leave the public IP enabled.
7. Once it is running, note the public IP.

### 2. Open the ports

In the instance's subnet security list, allow inbound TCP **22** (SSH) and **80** and **443** (web). Keep **4000** closed to the internet: the API will sit behind the proxy in step 7.

On the machine itself, Ubuntu's firewall also blocks ports by default:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80
sudo ufw allow 443
sudo ufw enable
```

### 3. Install what the server needs

Connect with `ssh ubuntu@YOUR_PUBLIC_IP`, then:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git postgresql postgresql-contrib tesseract-ocr tesseract-ocr-eng
# Node 24 via nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 24 && nvm alias default 24
node --version   # should print v24.x
```

Check Tesseract: `tesseract --version` should print a version number.

### 4. Create the database

```bash
sudo -u postgres psql
```

Inside `psql`, replace `CHANGE_THIS_PASSWORD` with a long random password:

```sql
CREATE USER parseflow WITH PASSWORD 'CHANGE_THIS_PASSWORD';
CREATE DATABASE parseflow OWNER parseflow;
\q
```

PostgreSQL listens on localhost only, which is the default. Keep it that way.

### 5. Get the code and configure it

```bash
git clone YOUR_REPOSITORY_URL parseflow
cd parseflow
npm ci
npm run shared:build
```

Create the upload folder, owned by the user that runs the API:

```bash
sudo mkdir -p /var/lib/parseflow/uploads
sudo chown -R ubuntu:ubuntu /var/lib/parseflow
```

Create `apps/api/.env` (it stays on the server and is never committed):

```bash
NODE_ENV=production
PORT=4000
DATABASE_URL=postgresql://parseflow:CHANGE_THIS_PASSWORD@localhost:5432/parseflow
FRONTEND_URL=https://YOUR-WEB-APP.vercel.app
STORAGE_PROVIDER=local
LOCAL_STORAGE_PATH=/var/lib/parseflow/uploads
OCR_PROVIDER=liteparse
OCR_MODEL=tesseract
# Optional: AI extraction. Leave unset to run on rules only.
# GEMINI_API_KEY=
# Keep off except while you load or reset data.
ALLOW_DATA_ADMIN=false
```

Use `OCR_MODEL=tesseract` to begin with. To try the preferred engine, run `npx lit models pull ocria-nano` inside `apps/api` once, then set `OCR_MODEL=ocria-nano`. The model download is about 60–75 MB.

### 6. Build, migrate and start

```bash
npm run db:migrate
npm run build -w @parseflow/api
curl http://localhost:4000/health        # should answer with a JSON status
```

To keep the API running after you log out and after a restart, create a systemd service at `/etc/systemd/system/parseflow-api.service`:

```ini
[Unit]
Description=ParseFlow API
After=network.target postgresql.service

[Service]
WorkingDirectory=/home/ubuntu/parseflow/apps/api
ExecStart=/home/ubuntu/.nvm/versions/node/v24/bin/node dist/server.js
Restart=always
User=ubuntu

[Install]
WantedBy=multi-user.target
```

The `ExecStart` path depends on the Node version nvm installed. Run `which node` and use that path if it differs.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now parseflow-api
sudo systemctl status parseflow-api     # should show active (running)
```

### 7. Put HTTPS and an access check in front of the API

ParseFlow has no sign-in of its own: anyone who can reach the API can use it. Do not leave it open to the internet. Put it behind something that checks who is coming in.

**Option 7a (recommended): Cloudflare Tunnel with Cloudflare Access.** Use a domain you control, and add it to Cloudflare. Install `cloudflared` on the server, create a tunnel that points `api.YOUR-DOMAIN` at `http://localhost:4000`, and add a Cloudflare Access policy that allows only your team's email addresses. The tunnel needs no open port, and Access requires a login before any request reaches the API. **Verify** the current free-plan seat limit for Access.

**Option 7b: Caddy with a password.** Install Caddy, point a domain at the server's IP, and add basic authentication. Caddy issues the HTTPS certificate automatically.

```caddyfile
api.YOUR-DOMAIN {
  basicauth {
    team HASHED_PASSWORD
  }
  reverse_proxy localhost:4000
}
```

Create the password hash with `caddy hash-password`. Replace `HASHED_PASSWORD` with its output, and keep the plain password out of the file.

### 8. Deploy the web app on Vercel

1. In Vercel, import the repository. Leave the root directory at the repository root. `vercel.json` handles the build.
2. Under **Environment Variables**, set `NEXT_PUBLIC_API_URL=https://api.YOUR-DOMAIN`.
3. Deploy, then copy the address Vercel gives you.
4. Go back to the server's `apps/api/.env`, set `FRONTEND_URL` to that address, and restart: `sudo systemctl restart parseflow-api`.

### 9. Check the result

1. Open the web app. Settings should show the storage as local disk and the OCR engine you chose.
2. In Settings, turn `ALLOW_DATA_ADMIN` on only if you need it: set it to `true` in `apps/api/.env`, restart, load the sample project, then set it back to `false` and restart.
3. Open the Harbourview sample project and compare its findings with `samples/README.md`.

### 10. Back up

Keep a daily copy of both the database and the uploads:

```bash
# crontab -e
30 2 * * * pg_dump -U parseflow -h localhost parseflow | gzip > /home/ubuntu/backups/db-$(date +\%F).sql.gz
40 2 * * * tar -czf /home/ubuntu/backups/uploads-$(date +\%F).tgz -C /var/lib/parseflow uploads
```

Create `/home/ubuntu/backups` first, and copy the backups off the machine. A backup on the same disk does not protect you from losing the machine.

## Option B, in brief

1. Create a Supabase project. Copy its session pooler connection string as `DATABASE_URL`.
2. Create a Render web service from the repository, with root directory `apps/api`, build `npm ci && npm run shared:build && npm run build -w @parseflow/api`, start `npm run start -w @parseflow/api`, and the variables from Option A.
3. Wait for the endpoint-support change for R2 before setting `STORAGE_PROVIDER` to anything other than `local`. Without it, uploads are lost on every restart, so do not run Option B with files until then.
4. Deploy the web app on Vercel as in step 8.

## Turning on reset and sample loading

Settings → Data lets you clear the database and load the Harbourview sample project. Both need the server to have `ALLOW_DATA_ADMIN=true`, and both ask you to type a phrase (`RESET` or `LOAD SAMPLES`) before they run.

Leave it off on any server a team uses. With no sign-in, anyone who can reach the Settings page could otherwise clear the data.

## Known gaps before this is a production service

- No sign-in or per-user access. The access check in step 7 is the only protection.
- The S3 storage adapter has no custom endpoint, so R2 and Supabase Storage need a code change.
- Option B's memory limit for OCR is unverified.
- The OCRia model's install and speed on the Oracle machine are unverified in this repository.
