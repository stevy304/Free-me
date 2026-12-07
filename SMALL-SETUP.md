# Small setup: two servers and Cloudflare R2

The cheapest way to run Getplay for real: one **main server** for everything people click, one **media server** for
video work, and videos in **Cloudflare R2** (no bandwidth fees). When it outgrows this, move to the four-server layout
in [DEPLOYMENT.md](DEPLOYMENT.md): the same installer, the same settings file.

| Server | Runs | Install |
| --- | --- | --- |
| Main (e.g. 10.0.1.10) | Caddy (HTTPS), web, API, PostgreSQL, Redis, nightly backups | `ROLE=main` |
| Media (e.g. 10.0.1.30) | FFmpeg workers, Whisper subtitles, scratch disk | `ROLE=media` |
| Cloudflare R2 | Video sources, renditions, thumbnails; served by Cloudflare's network | `storage-setup.sh` + dashboard |

Why split this way: a long 4K transcode or a subtitle run uses every CPU core for minutes. On its own server it never
slows down the site, sign-in or search. Viewers watch from Cloudflare, so neither server carries video traffic.

## What it costs (December 2026, before VAT)

Prices change: Hetzner raised cloud prices twice in 2026. Check hetzner.com and the Cloudflare R2 pricing page before buying.

| Item | Pick | Per month |
| --- | --- | --- |
| Main server | Hetzner CX33 (4 vCPU, 8 GB, 80 GB disk) | about €8.50 |
| Media server | Hetzner CX43 (8 vCPU, 16 GB, 160 GB disk) | about €16 |
| Public IPv4 addresses | 2 (Hetzner charges for each) | about €1 |
| Private network | Hetzner Cloud Network | free |
| Video storage | Cloudflare R2: $0.015 per GB, first 10 GB free, **no fee for viewers' traffic** | $0–15 (see below) |
| Domain | any registrar, about $10–15 a year | about $1 |
| Email (sign-in codes) | an SMTP service's free tier (Brevo, Resend, …) | $0 |
| Claude Haiku (moderation, subtitle translation) | Anthropic API, pay as you go | a few dollars |
| **Total to start** | | **about $30–35** |

Video storage grows with uploads: one hour of 1080p video is about 3.5 GB of renditions plus its source.
100 hours ≈ 400 GB ≈ $6 a month; 1,000 hours ≈ 4 TB ≈ $60. Viewing is free on R2, however many people watch.

When to grow: the main server first goes to CX43 (a resize in the Hetzner console, a few minutes down). When uploads
queue for long, add a second media server (same `ROLE=media` command) or rent a GPU ([DEPLOYMENT.md](DEPLOYMENT.md)).

## Install

Both servers: Ubuntu 24.04, in the **same Hetzner location**, joined to one Cloud Network (e.g. `10.0.1.0/24`).
Copy the repository's `deploy/ubuntu` folder to each (or clone the repository).

1. **R2 bucket.** In the Cloudflare dashboard: R2 → create bucket `freeme-media`; R2 → Manage API tokens → create a
   token with *Object Read & Write* on that bucket. Note the Access Key ID, the Secret and your account id. Then,
   from any computer with the aws CLI:

   ```bash
   AWS_ACCESS_KEY_ID=… AWS_SECRET_ACCESS_KEY=… S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com \
   S3_BUCKET=freeme-media APP_URL=https://your-domain ./storage-setup.sh
   ```

   It sets CORS (browsers upload straight to R2) and cleans abandoned uploads.
2. **Public videos only.** R2 → the bucket → Settings → *Custom domains*: connect `media.your-domain` (your domain
   must be on Cloudflare). Then Security → WAF → *Custom rules* → create a rule for that host:
   *Hostname equals `media.your-domain` and URI Path does not start with `/pub/`* → **Block**. Private and unlisted
   sources stay unreachable; published videos are served and cached by Cloudflare. Don't use the `r2.dev` address
   (rate limited, not for production).
3. **Main server:**

   ```bash
   sudo ROLE=main PRIVATE_IP=10.0.1.10 MEDIA_NODE=10.0.1.30 FREEME_DOMAIN=your-domain ACME_EMAIL=you@your-domain ./install.sh
   ```

   The first run installs PostgreSQL and Redis with generated passwords, writes `DATABASE_URL`, `REDIS_URL`, `APP_URL`
   and `SESSION_SECRET` into `/etc/freeme/freeme.env`, and stops. Fill the rest of that file:

   ```
   STORAGE_DRIVER=s3
   S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   S3_REGION=auto
   S3_BUCKET=freeme-media
   S3_ACCESS_KEY=…
   S3_SECRET_KEY=…
   MEDIA_PUBLIC_BASE_URL=https://media.your-domain/pub
   ```

   plus mail (`SMTP_*`), Google sign-in and `ADMIN_EMAILS`. Run the same command again: it builds the app, creates the
   database tables, starts the API and web, and gets the HTTPS certificate once DNS points `your-domain` at this server.
4. **Media server:** copy the settings file, then install:

   ```bash
   ssh root@10.0.1.10 cat /etc/freeme/freeme.env | sudo tee /etc/freeme/freeme.env >/dev/null
   sudo ROLE=media PRIVATE_IP=10.0.1.30 ./install.sh
   ```

   It installs FFmpeg and Whisper (the `small` model; `WHISPER_MODEL_SIZE=base` is faster on a busy box) and starts
   one worker. The main server's firewall already lets it reach PostgreSQL, Redis and the API.
5. **Check:** `https://your-domain/api/health` shows `database: ok, redis: ok`; Admin → System shows storage and CDN
   green; sign in, upload a video, publish it, play it on a phone.

### Storage savings (set for you)

The main server's installer adds these to `/etc/freeme/freeme.env` unless you already set them, so storage stays
small while the budget is small (details in [ENVIRONMENT.md](ENVIRONMENT.md)):

| Setting | Value | What it saves |
| --- | --- | --- |
| `SOURCE_RETENTION_DAYS` | `30` | The original upload (often the biggest file) is deleted 30 days after the video is ready; the playable qualities stay. A video still under 50 views by then keeps up to 720p for good. |
| `HD_MIN_VIEWS` | `50` | 1080p and above are made only once a video has 50 views (Premium creators get them at once). Most uploads are never watched that much. |
| `MAX_UPLOAD_MB` | `2048` | Uploads up to 2 GB (about an hour of phone video). Larger files are refused. |

Already built in: uploads are made smaller in the browser before they are sent, a creator's file that is already
fine is reused instead of encoded again, popular videos get AV1 (about a third smaller), and video files are cached
by Cloudflare for good. Change any value in the settings file and restart the services
(`systemctl restart freeme-api freeme-web 'freeme-worker@*'`) once the budget grows.

Both servers get a 4 GB swap file (under 12 GB of memory) and PostgreSQL settings sized for a small machine.
Backups: fill `/etc/freeme/backup.env` on the main server (an R2 bucket works: `AWS_ENDPOINT_URL` is the R2
endpoint), see [BACKUP-AND-RECOVERY.md](BACKUP-AND-RECOVERY.md).

Updates: run the same install command again on each server (main first), or use the automatic releases in
[DEPLOYMENT.md](DEPLOYMENT.md).
