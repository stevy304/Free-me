#!/usr/bin/env bash
# Getplay server installer for Ubuntu 24.04 LTS (no containers). Run as root on each server with its role:
#
#   sudo ROLE=db    PRIVATE_IP=10.0.1.20 DB_PASSWORD=... REDIS_PASSWORD=... ./install.sh
#   sudo ROLE=app   PRIVATE_IP=10.0.1.11 ./install.sh                  # application node B
#   sudo ROLE=edge  PRIVATE_IP=10.0.1.10 FREEME_DOMAIN=freeme.example ACME_EMAIL=ops@freeme.example ./install.sh   # node A: app + Caddy
#   sudo ROLE=media PRIVATE_IP=10.0.1.30 WORKERS=2 ./install.sh
#
# Two servers (SMALL-SETUP.md): one "main" server for everything people click (database, Redis, API, web, HTTPS) and
# one media server for video work (FFmpeg and Whisper). Videos live in object storage (Cloudflare R2 or any S3).
#
#   sudo ROLE=main  PRIVATE_IP=10.0.1.10 MEDIA_NODE=10.0.1.30 FREEME_DOMAIN=freeme.example ACME_EMAIL=ops@freeme.example ./install.sh
#   sudo ROLE=media PRIVATE_IP=10.0.1.30 ./install.sh      # after copying /etc/freeme/freeme.env from the main server
#
# Common options: PRIVATE_SUBNET (10.0.1.0/24), ADMIN_SSH_FROM (address allowed to SSH; default: anywhere),
# FREEME_REPO, FREEME_REF (git ref to install, default main), APP_NODES ("10.0.1.10 10.0.1.11"),
# PGBOUNCER=1 (connection pooling on the database server, for several app servers; see GROWTH.md).
# Safe to run again: it updates packages, code and configuration in place.
set -euo pipefail

ROLE=${ROLE:?set ROLE to main, media, db, app or edge}
PRIVATE_IP=${PRIVATE_IP:?set PRIVATE_IP (this server on the private network)}
PRIVATE_SUBNET=${PRIVATE_SUBNET:-10.0.1.0/24}
FREEME_REPO=${FREEME_REPO:-https://github.com/stevy304/Free-me.git}
FREEME_REF=${FREEME_REF:-main}
if [ "$ROLE" = main ]; then APP_NODES=${APP_NODES:-$PRIVATE_IP}; else APP_NODES=${APP_NODES:-"10.0.1.10 10.0.1.11"}; fi
ENV_FILE=/etc/freeme/freeme.env
HERE=$(cd "$(dirname "$0")" && pwd)
log() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }

[ "$(id -u)" = 0 ] || { echo "Run as root (sudo)."; exit 1; }
. /etc/os-release
[ "$ID" = ubuntu ] || { echo "This installer targets Ubuntu (found $ID)."; exit 1; }

base() {
  log "Base system"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  apt-get upgrade -yq
  apt-get install -yq ca-certificates curl gnupg git ufw unattended-upgrades jq
  dpkg-reconfigure -fnoninteractive unattended-upgrades
  timedatectl set-timezone UTC || true
  id freeme >/dev/null 2>&1 || useradd --system --home /opt/freeme --shell /usr/sbin/nologin freeme
  install -d -o freeme -g freeme /opt/freeme /var/lib/freeme
  install -d -o root -g freeme -m 750 /etc/freeme
  log "Firewall (deny by default)"
  ufw --force default deny incoming
  ufw --force default allow outgoing
  if [ -n "${ADMIN_SSH_FROM:-}" ]; then ufw allow from "$ADMIN_SSH_FROM" to any port 22 proto tcp; else ufw allow 22/tcp; echo "Note: SSH is open to all; set ADMIN_SSH_FROM to restrict it."; fi
  ufw --force enable
}

node22() {
  if ! command -v node >/dev/null || ! node -v | grep -q '^v22\.'; then
    log "Node.js 22 LTS"
    install -d -m 755 /etc/apt/keyrings
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
    echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
    apt-get update -q && apt-get install -yq nodejs
  fi
}

code() {
  log "Getplay code ($FREEME_REF)"
  if [ ! -d /opt/freeme/app/.git ]; then sudo -u freeme git clone --quiet "$FREEME_REPO" /opt/freeme/app; fi
  sudo -u freeme git -C /opt/freeme/app fetch --quiet --tags origin
  sudo -u freeme git -C /opt/freeme/app checkout --quiet --force "$FREEME_REF"
  sudo -u freeme git -C /opt/freeme/app reset --quiet --hard "origin/$FREEME_REF" 2>/dev/null || true
  cd /opt/freeme/app
  sudo -u freeme npm ci --no-audit --no-fund
  sudo -u freeme npm run build -w @getplay/api
  if [ "$1" = web ]; then sudo -u freeme NEXT_TELEMETRY_DISABLED=1 npm run build -w @getplay/web; fi
}

envfile() {
  if [ ! -f /etc/freeme/freeme.env ]; then
    install -o root -g freeme -m 640 "$HERE/freeme.env.example" /etc/freeme/freeme.env
    echo "Created /etc/freeme/freeme.env from the template: fill it in, then run this installer again."
    exit 2
  fi
  chown root:freeme /etc/freeme/freeme.env && chmod 640 /etc/freeme/freeme.env
  grep -q '^SESSION_SECRET=.\{32,\}' /etc/freeme/freeme.env || { echo "Set SESSION_SECRET (32+ characters) in /etc/freeme/freeme.env."; exit 2; }
}

units() {
  install -m 644 "$HERE"/systemd/*.service /etc/systemd/system/
  systemctl daemon-reload
}

db() {
  : "${DB_PASSWORD:?set DB_PASSWORD}" "${REDIS_PASSWORD:?set REDIS_PASSWORD}"
  local mem_mb; mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
  # A small server (main role, under 12 GB) gets fewer connections and smaller maintenance memory than a database node.
  local conns=300 maint=1024 wal=8GB
  if [ "$mem_mb" -lt 12000 ]; then conns=120; maint=$(( mem_mb / 16 )); wal=2GB; fi
  log "PostgreSQL 16"
  install -d -m 755 /etc/apt/keyrings
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc | gpg --dearmor --yes -o /etc/apt/keyrings/postgresql.gpg
  echo "deb [signed-by=/etc/apt/keyrings/postgresql.gpg] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list
  apt-get update -q && apt-get install -yq postgresql-16 postgresql-client-16 redis-server
  cat > /etc/postgresql/16/main/conf.d/freeme.conf <<CONF
listen_addresses = 'localhost,${PRIVATE_IP}'
max_connections = ${conns}
shared_buffers = $((mem_mb / 4))MB
effective_cache_size = $((mem_mb * 3 / 4))MB
maintenance_work_mem = ${maint}MB
work_mem = 16MB
wal_level = replica
max_wal_size = ${wal}
random_page_cost = 1.1
effective_io_concurrency = 200
password_encryption = scram-sha-256
log_min_duration_statement = 500
CONF
  grep -q "freeme-app-nodes" /etc/postgresql/16/main/pg_hba.conf || echo "host freeme freeme ${PRIVATE_SUBNET} scram-sha-256 # freeme-app-nodes" >> /etc/postgresql/16/main/pg_hba.conf
  systemctl restart postgresql
  sudo -u postgres psql -qc "DO \$\$BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='freeme') THEN CREATE ROLE freeme LOGIN; END IF; END\$\$;"
  sudo -u postgres psql -qc "ALTER ROLE freeme PASSWORD '${DB_PASSWORD}';"
  sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='freeme'" | grep -q 1 || sudo -u postgres createdb -O freeme freeme

  [ "${PGBOUNCER:-0}" = 1 ] && pgbouncer_setup

  log "Redis"
  sed -i -E "s/^#? ?bind .*/bind 127.0.0.1 ${PRIVATE_IP}/; s/^#? ?requirepass .*/requirepass ${REDIS_PASSWORD}/; s/^#? ?appendonly .*/appendonly yes/; s/^#? ?maxmemory-policy .*/maxmemory-policy noeviction/" /etc/redis/redis.conf
  grep -q '^requirepass' /etc/redis/redis.conf || echo "requirepass ${REDIS_PASSWORD}" >> /etc/redis/redis.conf
  systemctl restart redis-server
  for ip in $APP_NODES ${MEDIA_NODE:-10.0.1.30}; do ufw allow from "$ip" to any port 5432 proto tcp; ufw allow from "$ip" to any port 6379 proto tcp; done

  log "Backups"
  command -v aws >/dev/null || snap install aws-cli --classic
  install -m 750 "$HERE/backup.sh" /usr/local/bin/freeme-backup
  [ -f /etc/freeme/backup.env ] || install -m 600 /dev/null /etc/freeme/backup.env
  echo "15 2 * * * root set -a; . /etc/freeme/backup.env; set +a; /usr/local/bin/freeme-backup >> /var/log/freeme-backup.log 2>&1" > /etc/cron.d/freeme-backup
  echo "Fill /etc/freeme/backup.env (DATABASE_URL, BACKUP_S3_URI, AWS_* , AWS_ENDPOINT_URL); see BACKUP-AND-RECOVERY.md."
}

# PgBouncer (PGBOUNCER=1): thousands of API connections share a few dozen PostgreSQL ones (transaction pooling).
# Turn it on when you pass a few hundred connections: several app servers, or API_PROCESSES above 4. The app connects
# to port 6432 with ?pgbouncer=true; migrations and backups keep the direct port 5432 (DATABASE_DIRECT_URL).
pgbouncer_setup() {
  log "PgBouncer"
  apt-get install -yq pgbouncer
  cat > /etc/pgbouncer/pgbouncer.ini <<CONF
[databases]
freeme = host=127.0.0.1 port=5432 dbname=freeme

[pgbouncer]
listen_addr = 127.0.0.1,${PRIVATE_IP}
listen_port = 6432
auth_type = scram-sha-256
auth_file = /etc/pgbouncer/userlist.txt
pool_mode = transaction
max_client_conn = ${PGBOUNCER_MAX_CLIENTS:-4000}
default_pool_size = ${PGBOUNCER_POOL:-40}
reserve_pool_size = 10
max_prepared_statements = 200
server_idle_timeout = 60
ignore_startup_parameters = extra_float_digits,options
CONF
  install -o postgres -g postgres -m 640 /dev/null /etc/pgbouncer/userlist.txt
  printf '"freeme" "%s"\n' "${DB_PASSWORD}" > /etc/pgbouncer/userlist.txt
  systemctl enable --now pgbouncer && systemctl restart pgbouncer
  for ip in $APP_NODES ${MEDIA_NODE:-10.0.1.30}; do ufw allow from "$ip" to any port 6432 proto tcp; done
}

app() {
  envfile; node22; code web; units
  [ "$ROLE" = main ] && migrate
  systemctl enable --now freeme-api freeme-web
  systemctl restart freeme-api freeme-web
  for ip in $APP_NODES; do ufw allow from "$ip" to any port 3000 proto tcp; ufw allow from "$ip" to any port 4000 proto tcp; done
  # The media server's nginx-rtmp asks the API whether an encoder's key is valid (Live, DEPLOYMENT.md).
  [ -n "${MEDIA_NODE:-}" ] && ufw allow from "$MEDIA_NODE" to any port 4000 proto tcp
  true
}

edge() {
  : "${FREEME_DOMAIN:?set FREEME_DOMAIN}" "${ACME_EMAIL:?set ACME_EMAIL}"
  app
  log "Caddy (HTTPS and load balancing)"
  apt-get install -yq debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q && apt-get install -yq caddy
  install -m 644 "$HERE/Caddyfile" /etc/caddy/Caddyfile
  local a b; read -r a b <<< "$APP_NODES"
  install -d /etc/systemd/system/caddy.service.d
  printf '[Service]\nEnvironment=FREEME_DOMAIN=%s ACME_EMAIL=%s APP_NODE_A=%s APP_NODE_B=%s\n' "$FREEME_DOMAIN" "$ACME_EMAIL" "$a" "${b:-$a}" > /etc/systemd/system/caddy.service.d/freeme.conf
  systemctl daemon-reload && systemctl enable --now caddy && systemctl reload caddy || systemctl restart caddy
  ufw allow 80/tcp; ufw allow 443/tcp; ufw allow 443/udp
}

# Subtitles: whisper.cpp and a speech model on every media server (automatic captions, their English translation and
# the check of what is said in each video). WHISPER=off skips it; WHISPER_MODEL_SIZE=base|small|medium (default small).
whisper() {
  [ "${WHISPER:-on}" = off ] && { echo "Whisper skipped (WHISPER=off): no automatic subtitles."; return; }
  log "Whisper (automatic subtitles)"
  apt-get install -yq build-essential cmake
  local dir=/opt/whisper.cpp size=${WHISPER_MODEL_SIZE:-small}
  if [ -d "$dir/.git" ]; then git -C "$dir" pull -q --ff-only || true; else git clone -q --depth 1 https://github.com/ggml-org/whisper.cpp "$dir"; fi
  cmake -S "$dir" -B "$dir/build" -DCMAKE_BUILD_TYPE=Release >/dev/null
  cmake --build "$dir/build" -j "$(nproc)" --config Release --target whisper-cli >/dev/null
  [ -f "$dir/models/ggml-$size.bin" ] || (cd "$dir" && bash ./models/download-ggml-model.sh "$size" >/dev/null)
  local env=/etc/freeme/freeme.env
  grep -q '^WHISPER_CPP_PATH=' "$env" || echo "WHISPER_CPP_PATH=$dir/build/bin/whisper-cli" >> "$env"
  grep -q '^WHISPER_MODEL=' "$env" || echo "WHISPER_MODEL=$dir/models/ggml-$size.bin" >> "$env"
  grep -q '^WHISPER_THREADS=' "$env" || echo "WHISPER_THREADS=$(( $(nproc) / 2 > 0 ? $(nproc) / 2 : 1 ))" >> "$env"
  "$dir/build/bin/whisper-cli" --help >/dev/null 2>&1 && echo "Whisper ready: $dir/models/ggml-$size.bin"
}

media() {
  envfile; swap; node22
  log "FFmpeg"
  apt-get install -yq ffmpeg
  whisper
  code api; units
  install -d -o freeme -g freeme /var/lib/freeme/scratch
  local n=${WORKERS:-$(( $(nproc) / 8 > 0 ? $(nproc) / 8 : 1 ))}
  for i in $(seq 1 "$n"); do systemctl enable --now "freeme-worker@$i"; systemctl restart "freeme-worker@$i"; done
  echo "Running $n worker instance(s)."
}

# Swap on small servers, so building the web app or a long video never runs out of memory.
swap() {
  local mem_mb; mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
  [ "$mem_mb" -lt 12000 ] || return 0
  if ! swapon --show=NAME --noheadings | grep -q .; then
    log "Swap (4 GB)"
    [ -f /swapfile ] || { fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null; }
    swapon /swapfile
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
  echo 'vm.swappiness=10' > /etc/sysctl.d/90-freeme.conf && sysctl -q -p /etc/sysctl.d/90-freeme.conf
}

setenv() { if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else echo "$1=$2" >> "$ENV_FILE"; fi; }

# The main server writes the settings it knows itself: database and Redis addresses with generated passwords (kept on
# later runs), the site address and the session secret. The owner adds storage keys, mail and sign-in.
mainenv() {
  [ -f "$ENV_FILE" ] || install -o root -g freeme -m 640 "$HERE/freeme.env.example" "$ENV_FILE"
  local cur
  cur=$(sed -n 's|^DATABASE_URL=postgresql://freeme:\([^@]*\)@.*|\1|p' "$ENV_FILE"); [ "$cur" = CHANGE_ME ] && cur=
  DB_PASSWORD=${DB_PASSWORD:-${cur:-$(openssl rand -hex 24)}}
  cur=$(sed -n 's|^REDIS_URL=redis://:\([^@]*\)@.*|\1|p' "$ENV_FILE"); [ "$cur" = CHANGE_ME ] && cur=
  REDIS_PASSWORD=${REDIS_PASSWORD:-${cur:-$(openssl rand -hex 24)}}
  if [ "${PGBOUNCER:-0}" = 1 ]; then
    setenv DATABASE_URL "postgresql://freeme:${DB_PASSWORD}@${PRIVATE_IP}:6432/freeme?pgbouncer=true"
    setenv DATABASE_DIRECT_URL "postgresql://freeme:${DB_PASSWORD}@${PRIVATE_IP}:5432/freeme"
  else
    setenv DATABASE_URL "postgresql://freeme:${DB_PASSWORD}@${PRIVATE_IP}:5432/freeme"
  fi
  setenv REDIS_URL "redis://:${REDIS_PASSWORD}@${PRIVATE_IP}:6379"
  setenv APP_URL "https://${FREEME_DOMAIN}"
  grep -q '^SESSION_SECRET=.\{32,\}' "$ENV_FILE" || setenv SESSION_SECRET "$(openssl rand -hex 32)"
}

# Database schema (and the first data, once), before the API starts on new code.
migrate() {
  log "Database schema"
  sudo -u freeme bash -c 'cd /opt/freeme/app && set -a && . /etc/freeme/freeme.env && set +a && DATABASE_URL=${DATABASE_DIRECT_URL:-$DATABASE_URL} npx prisma migrate deploy'
  if [ ! -f /var/lib/freeme/.seeded ]; then
    sudo -u freeme bash -c 'cd /opt/freeme/app && set -a && . /etc/freeme/freeme.env && set +a && DATABASE_URL=${DATABASE_DIRECT_URL:-$DATABASE_URL} npm run db:seed' && touch /var/lib/freeme/.seeded
  fi
}

# Everything people click on one server: PostgreSQL, Redis, API, web and Caddy. Video work runs on the media server.
main() {
  : "${FREEME_DOMAIN:?set FREEME_DOMAIN}" "${ACME_EMAIL:?set ACME_EMAIL}" "${MEDIA_NODE:?set MEDIA_NODE to the private IP of the media server}"
  apt-get install -yq openssl
  swap
  mainenv
  db
  if grep -qE '^S3_(ACCESS_KEY|SECRET_KEY)=$' "$ENV_FILE" || grep -q 'your-objectstorage\|media.freeme.example' "$ENV_FILE"; then
    echo "Database and Redis are ready. Now fill the storage settings (S3_*, MEDIA_PUBLIC_BASE_URL; SMALL-SETUP.md) and"
    echo "mail/sign-in in $ENV_FILE, then run this installer again."
    exit 2
  fi
  edge
  echo "Copy $ENV_FILE to the media server (same path), then run ROLE=media there."
}

base
case "$ROLE" in
  main) main ;;
  db) db ;;
  app) app ;;
  edge) edge ;;
  media) media ;;
  *) echo "Unknown ROLE $ROLE"; exit 1 ;;
esac
log "Done: $ROLE on $PRIVATE_IP"
