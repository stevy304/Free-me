# Growing to 5 million users in Rwanda, paid for by revenue

Getplay starts on two small servers (about $30 a month, [SMALL-SETUP.md](SMALL-SETUP.md)) and is built so that every
step up is the same code with more or bigger servers. **Buy the next step only when a measured limit says so and
revenue covers it.** Nothing here needs to be bought on day one.

## What 5 million means in Rwanda

Rwanda has about 14.4 million people. 4.74 million used the internet at the end of 2026 and 1.40 million used social
media (DataReportal, Digital 2027). 34% of households own a smartphone (62% in towns, 23% in rural areas; NISR EICV7).
So **5 million accounts is every Rwandan online**: a long-term ceiling, not a launch target. The plan below goes by
**monthly active users**, the number that drives cost.

Viewers here pay for their own data (about 330–800 RWF per GB), so they watch less and at lower quality than in rich
markets. The scenarios assume **4 hours a month per user at 0.7–0.8 Mb/s on average** (mostly 360p–480p Moments).
Replace these with the numbers from Admin → Playback Health once real viewers arrive.

## The stages

Costs come from the repository's calculator, so they move when you change an input:

```bash
for f in deploy/growth/*.json; do echo "$f"; npm run --silent plan:capacity -- "$f" | grep -A8 '"monthlyUsd"'; done
```

| Stage | Monthly users | Servers | Watched hours | Peak viewers at once | Peak traffic | Cost a month (with 25% spare) | Per user |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 0. Launch | 20,000 | main + media (2 small cloud servers) | 80,000 | 440 | 0.4 Gb/s | **about $75** | 5 RWF |
| 1. Kigali | 100,000 | main (bigger) + 2 media | 400,000 | 2,200 | 1.8 Gb/s | **about $220** | 3 RWF |
| 2. National | 500,000 | 4-server layout: dedicated database, 2 app, 2–3 media; GPU on demand | 2M | 11,000 | 9 Gb/s | **about $780** | 2 RWF |
| 3. Big | 2,000,000 | database + replica, PgBouncer, 4 app, 4 media | 8M | 44,000 | 33 Gb/s | **about $8,900** with a paid CDN contract | 6 RWF |
| 4. Everyone | 5,000,000 | bigger database, 2 replicas, separate Redis, 8–10 app, 8 media | 20M | 111,000 | 78 Gb/s | **about $21,000** with a paid CDN, **about $8,500** with own caches in Kigali | 2–6 RWF |

Read it this way:

- **Up to 500,000 users, video delivery is almost free.** Videos sit in Cloudflare R2, which charges nothing for
  traffic to viewers; the cost is storage ($15 per TB) and a few servers. This is the stage to win the market in.
- **From about 2 million users, delivery is most of the bill.** Tens of petabytes a month (several thousand
  terabytes) will not stay on a free plan, so expect a Cloudflare contract (the scenario assumes $0.002 per GB).
  The cheaper path is **own cache servers in Kigali**: at the Rwanda Internet Exchange (RINEX) or inside MTN and Airtel,
  filled from R2 (`stage4-5m-own-caches.json`: about $0.0003 per GB, more servers). This is what Netflix and
  YouTube do in every country.
- **Per user, the platform costs 2–6 RWF a month.** For comparison, one bought Spark is 10 RWF.

## When to take the next step

Take a step when **both** are true: the measured limit is reached, and the last three months' revenue covers the
next stage's cost. The limits come from Admin → System, Playback Health and the alerts in `deploy/monitoring`.

| Sign | Step |
| --- | --- |
| Main server CPU above 70% at the evening peak, or API p95 above 500 ms (`SlowApi`) | Resize the main server (a few minutes down), then move to the 4-server layout ([DEPLOYMENT.md](DEPLOYMENT.md)) |
| Uploads wait more than 10 minutes in the queue | Add a media server (`ROLE=media`), or turn on the GPU on demand (Admin → Secrets) |
| More than a few hundred database connections (several app servers, `API_PROCESSES` above 4) | `PGBOUNCER=1` on the database server ([below](#connection-pooling-pgbouncer)) |
| Database CPU above 60% at peak | A read replica, `DATABASE_READ_URL` ([below](#read-replica)) |
| Cloudflare asks about your traffic, or R2 storage passes 50 TB | Talk to Cloudflare about a contract; get quotes for caches at RINEX, MTN and Airtel |
| Playback Health: Rwanda's start time or rebuffering gets worse | Check that Rwandan viewers are served from Kigali (the `cf-ray` response header ends in `KGL`) before buying anything |

## What keeps it cheap (already built)

- **Video never touches the servers.** Browsers upload straight to storage; viewers watch from the CDN.
- **Expensive work waits for viewers.** 1080p and above are made only when a video reaches `HD_MIN_VIEWS` (100);
  AV1 (a third fewer bytes per view) only at `AV1_MIN_VIEWS` (500). Most uploads are watched little and never cost these.
- **Free viewers stop at 720p** (`FREE_MAX_QUALITY`), and the player saves data on slow or metered connections.
- **Per-title encoding** gives simple videos fewer bits (36% fewer on the test pattern).
- **Watching barely touches the database.** Views, watch time and resume positions are added up in Redis and written
  every 15 seconds in a few statements; sessions and video facts are cached in each process (ARCHITECTURE.md,
  "Watching at scale").
- **Shared feed parts are cached** for 60 seconds (`FEED_CACHE_SECONDS`), so a million visitors cost about what a
  thousand do.
- **Originals can be deleted** after `SOURCE_RETENTION_DAYS` (90 in the example settings); they are often the
  biggest file.

## Added for this plan

### Storage limit per Space

`STORAGE_QUOTA_GB` (default 50) and `STORAGE_QUOTA_PREMIUM_GB` (default 500). It counts every rendition, the originals
still kept, and uploads in progress; ads do not count. An upload that would go over is refused before it starts
(`413 STORAGE_FULL`, with how much is used), and Creator Hub shows a meter that turns red above 90%. Storage is the
only cost that grows for ever, so it is the one limit every Space has. 50 GB is about 14 hours of 720p, or thousands of
Moments, and costs at most $0.75 a month to keep.

### Read replica

`DATABASE_READ_URL` points public browsing (home, Moments, search, Trending, a Space's videos, Up next) at a
PostgreSQL streaming replica. Sign-in, uploads, payments, likes, follows and everything a person has just changed stay
on the primary. Every 10 seconds the API checks the replica; if it does not answer, or is more than
`DATABASE_READ_MAX_LAG_SECONDS` (30) behind, reads go back to the primary on their own and come back when it recovers.
`/api/health` reports `replica: { ok, lagSeconds }`; a broken replica slows the site, it never stops it.

Setting one up (on a second database server, same size, same private network):

```bash
# On the primary: a replication user, and allow the replica's address.
sudo -u postgres psql -c "CREATE ROLE replicator REPLICATION LOGIN PASSWORD '…';"
echo "host replication replicator 10.0.1.21/32 scram-sha-256" | sudo tee -a /etc/postgresql/16/main/pg_hba.conf
sudo systemctl reload postgresql
# On the replica (PostgreSQL 16 installed, stopped, empty data directory):
sudo -u postgres pg_basebackup -h 10.0.1.20 -U replicator -D /var/lib/postgresql/16/main -R -X stream -P
sudo systemctl start postgresql
```

Then add `DATABASE_READ_URL=postgresql://freeme:…@10.0.1.21:5432/freeme` on every app server and restart the API.
The installer already sets `wal_level = replica`.

### Connection pooling (PgBouncer)

Run the installer on the database server (or the main server) with `PGBOUNCER=1`. PgBouncer listens on port 6432 in
transaction mode, so thousands of API connections share 40 PostgreSQL connections (`PGBOUNCER_POOL`). On the main
server the installer writes `DATABASE_URL` with port 6432 and `?pgbouncer=true`, and `DATABASE_DIRECT_URL` (port 5432)
which migrations and seeding use; on a separate database server, set both by hand on the app servers. Backups keep
using the direct address in `/etc/freeme/backup.env`.

## Rwanda-specific levers worth more than servers

1. **A zero-rated or cheap "Getplay bundle" with MTN and Airtel.** Data cost is what limits watching here. A bundle
   (like the operators' social bundles) raises watch hours more than any feature, and the operator may host the caches.
2. **Local caches** (stage 3–4): traffic stays inside Rwanda, which is cheaper for everyone and starts faster.
3. **Keep the default quality low.** Most phones here are small screens on metered data: 360p–480p looks fine and
   costs a third of 720p.

## What not to buy early

Kubernetes, several regions, a managed database or a paid CDN before 500,000 users. Each multiplies the bill and the
work, and none is needed while one database and Cloudflare's free delivery carry the load. The upgrade path above
is the same installer and the same settings file at every stage.

## Before trusting these numbers

They are planning estimates, not measurements. Before each step, run the load tests in
[deploy/loadtest/RESULTS.md](deploy/loadtest/RESULTS.md) on the real servers, and replace the scenario inputs
(watch hours, Mb/s, stored TB) with the figures from Admin → System and Playback Health.
