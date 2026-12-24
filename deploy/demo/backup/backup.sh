#!/usr/bin/env bash
# Backups of every Odoo database of this server and its attached files (see ../README.md).
#
#   backup.sh schedule        every night at BACKUP_TIME, and the restore test once a week (the service)
#   backup.sh run [label]     back up now, e.g. "update" before an update
#   backup.sh verify          restore the newest backups on a throw-away PostgreSQL and check them
#   backup.sh check           fail when backups or their test are late or failed (health check, daily alert)
#   backup.sh list            what is kept
#   backup.sh restore DB SET  replace a database and its files with a backup (use ../restore.sh)
#   backup.sh keep            retention rule: set names on stdin, the ones to keep on stdout
#
# A set is a directory /backups/<database>/<UTC time>-<label>/ holding db.dump, filestore.tar.gz and
# SHA256SUMS. It gets its name only once complete.
set -euo pipefail

ROOT="${BACKUP_ROOT:-/backups}"
FILESTORE="${FILESTORE_ROOT:-/var/lib/odoo/filestore}"
STATE="$ROOT/.state"
KEEP_LATEST=3 KEEP_DAYS=7 KEEP_WEEKS=4 KEEP_MONTHS=6
MIN_FREE_MB="${BACKUP_MIN_FREE_MB:-2048}"
SET_NAME='^[0-9]{8}T[0-9]{6}Z-[a-z-]+$'
DB_NAME='^[A-Za-z0-9][A-Za-z0-9_.-]*$'
MAX_AGE_HOURS=30          # one night missed
MAX_TEST_AGE_HOURS=204    # 8.5 days: one weekly test missed
TEST_EVERY_HOURS=156      # 6.5 days: the seventh night

log() { echo "[backup] $(date '+%F %T') $*"; }
fail() { log "ERROR: $*" >&2; return 1; }

# ------------------------------------------------------------------ retention
keep() {
  local name day week month wanted n=0
  local -A days=() weeks=() months=()
  while read -r name; do
    day="${name:0:8}" month="${name:0:6}" week=$(date -u -d "${name:0:8}" +%G%V)
    wanted=0
    n=$((n + 1))
    if (( n <= KEEP_LATEST )); then wanted=1; fi
    if [[ -z "${days[$day]:-}" ]] && (( ${#days[@]} < KEEP_DAYS )); then days[$day]=1 wanted=1; fi
    if [[ -z "${weeks[$week]:-}" ]] && (( ${#weeks[@]} < KEEP_WEEKS )); then weeks[$week]=1 wanted=1; fi
    if [[ -z "${months[$month]:-}" ]] && (( ${#months[@]} < KEEP_MONTHS )); then months[$month]=1 wanted=1; fi
    if (( wanted )); then echo "$name"; fi
  done < <(grep -E "$SET_NAME" | sort -r)
}

# ------------------------------------------------------------------ helpers
databases() {
  psql -d postgres -tAc "SELECT datname FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres' ORDER BY 1"
}
sets() {
  if [[ -d "$ROOT/$1" ]]; then find "$ROOT/$1" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | grep -E "$SET_NAME" | sort -r || true; fi
}
newest() { sets "$1" | sed -n 1p; }
age_hours() { echo $(( ($(date +%s) - $(date -r "$1" +%s)) / 3600 )); }
older_than() { [[ ! -e "$1" ]] || (( $(age_hours "$1") > $2 )); }
lock() {
  mkdir -p "$STATE"
  exec 9>"$STATE/lock"
  flock -w 3600 9 || fail "another backup is still running"
}

# ------------------------------------------------------------------ backup
backup_db() {
  local db="$1" name="$2" rc=0
  local dir="$ROOT/$db" part="$ROOT/$db/.partial"
  mkdir -p "$dir"
  rm -rf "${ROOT:?}/${db:?}/.partial"  # left by a run that was cut short
  mkdir "$part" || return 1
  # The database first: files are only ever added, so every file the dump names is there afterwards.
  pg_dump -Fc -d "$db" -f "$part/db.dump" || return 1
  if [[ -d "$FILESTORE/$db" ]]; then
    # tar returns 1 when a file changes while it is read, which a new attachment may do.
    tar -C "$FILESTORE/$db" --numeric-owner -czf "$part/filestore.tar.gz" . || rc=$?
    (( rc <= 1 )) || return 1
  else
    tar -czf "$part/filestore.tar.gz" -T /dev/null || return 1
  fi
  (cd "$part" && sha256sum db.dump filestore.tar.gz > SHA256SUMS) || return 1
  sync -f "$part/SHA256SUMS" || return 1
  mv "$part" "$dir/$name" || return 1
}

prune() {
  local db="$1" old
  comm -23 <(sets "$db" | sort) <(sets "$db" | keep | sort) | while read -r old; do
    if [[ "$old" == "${BACKUP_PIN:-}" ]]; then continue; fi  # about to be restored
    rm -rf "${ROOT:?}/${db:?}/${old:?}"
    log "$db: removed $old (retention)"
  done
}

# Outside copy, encrypted here with a public key: the private key is never on this server.
offsite() {
  local db="$1" name="$2" remote="${BACKUP_REMOTE%/}/$1" tmp="$STATE/offsite.tar.gpg" there old
  if [[ -z "${BACKUP_PUBLIC_KEY:-}" ]]; then
    fail "BACKUP_REMOTE is set without BACKUP_PUBLIC_KEY: nothing is sent unencrypted" || return 1
  fi
  mkdir -p "$STATE/gnupg"
  base64 -d <<<"$BACKUP_PUBLIC_KEY" > "$STATE/public.gpg" || return 1
  tar -C "$ROOT/$db" -cf - "$name" \
    | gpg --homedir "$STATE/gnupg" --batch --quiet --compress-algo none --recipient-file "$STATE/public.gpg" --encrypt \
    > "$tmp" || return 1
  rclone copyto "$tmp" "$remote/$name.tar.gpg" || return 1
  rm -f "${STATE:?}/offsite.tar.gpg"
  # Same retention, computed on what the storage holds: losing this server's copies removes nothing there.
  there=$(rclone lsf --files-only --include '*.tar.gpg' "$remote" | sed 's/\.tar\.gpg$//') || return 1
  comm -23 <(grep -E "$SET_NAME" <<<"$there" | sort) <(keep <<<"$there" | sort) | while read -r old; do
    rclone deletefile "$remote/$old.tar.gpg" || log "$db: could not remove $old from the outside storage"
  done
  log "$db: $name copied to the outside storage"
}

run() {
  local label="${1:-manual}" db name free dbs errors=0
  [[ "$label" =~ ^[a-z-]+$ ]] || fail "label: lower-case letters and dashes only"
  umask 077
  lock
  free=$(df -Pm "$ROOT" | awk 'NR==2 {print $4}')
  (( free >= MIN_FREE_MB )) || fail "only ${free} MB free, ${MIN_FREE_MB} needed"
  dbs=$(databases) || fail "PostgreSQL does not answer"
  name="$(date -u +%Y%m%dT%H%M%SZ)-$label"
  for db in $dbs; do
    if [[ ! "$db" =~ $DB_NAME ]]; then
      fail "unexpected database name: $db" || errors=1
      continue
    fi
    if ! backup_db "$db" "$name"; then
      rm -rf "${ROOT:?}/${db:?}/.partial"
      fail "$db: backup failed" || errors=1
      continue
    fi
    log "$db: $name, $(du -sh "$ROOT/$db/$name" | cut -f1)"
    prune "$db"
    if [[ -n "${BACKUP_REMOTE:-}" ]]; then
      if offsite "$db" "$name"; then
        touch "$STATE/offsite-$db"
      else
        # The backup itself is good: an update may go on. "check" raises the alert.
        fail "$db: outside copy failed" || true
      fi
    fi
  done
  return "$errors"
}

# ------------------------------------------------------------------ restore test
verify_db() {  # with PG* pointing to the throw-away server
  local db="$1" dir="$ROOT/$1/$2" users missing total
  (cd "$dir" && sha256sum --quiet -c SHA256SUMS) || return 1
  createdb verify || return 1
  pg_restore --exit-on-error --no-owner --no-privileges -d verify "$dir/db.dump" || return 1
  users=$(psql -d verify -tAc "SELECT count(*) FROM res_users WHERE active") || return 1
  (( users > 0 )) || { fail "$db: no user in the restored database" || return 1; }
  psql -d verify -tAc "SELECT DISTINCT store_fname FROM ir_attachment WHERE store_fname IS NOT NULL" \
    | sort > "$WORK/wanted" || return 1
  tar -tzf "$dir/filestore.tar.gz" | sed 's|^\./||' | sort > "$WORK/there" || return 1
  total=$(wc -l < "$WORK/wanted")
  missing=$(comm -23 "$WORK/wanted" "$WORK/there" | wc -l)
  # A few may already be missing on the live server; many means that the files were not saved.
  (( missing * 100 <= total )) || { fail "$db: $missing of $total attached files are not in the backup" || return 1; }
  dropdb verify || return 1
  log "$db: $2 restored and checked ($users users, $total attached files, $missing missing)"
}

stop_test_server() {
  gosu postgres "$BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "${WORK:?}"
}

verify() {
  local dbs db name errors=0
  lock
  dbs=$(databases) || fail "PostgreSQL does not answer"
  BIN="$(pg_config --bindir)"
  WORK=$(mktemp -d /tmp/verify.XXXXXX)
  trap stop_test_server EXIT
  chown postgres "$WORK"
  # Its own server, never the live one: Odoo would run the scheduled jobs of a second copy (emails, invoices).
  gosu postgres "$BIN/initdb" -D "$WORK/data" -A trust -U postgres -E UTF8 >/dev/null
  gosu postgres "$BIN/pg_ctl" -D "$WORK/data" -w -l "$WORK/log" \
    -o "-c listen_addresses='' -c unix_socket_directories='$WORK' -c fsync=off" start >/dev/null 9>&-
  export PGHOST="$WORK" PGUSER=postgres
  unset PGPASSWORD
  for db in $dbs; do
    name=$(newest "$db")
    if [[ -z "$name" ]]; then
      fail "$db: no backup to test" || errors=1
    elif verify_db "$db" "$name"; then
      touch "$STATE/verified-$db"
    else
      fail "$db: the restore test of $name failed" || errors=1
      dropdb --if-exists verify
    fi
  done
  return "$errors"
}

# ------------------------------------------------------------------ check
check() {
  local dbs db name errors=0
  dbs=$(databases) || { echo "PostgreSQL does not answer"; return 1; }
  for db in $dbs; do
    name=$(newest "$db")
    if [[ -z "$name" ]]; then
      echo "$db: no backup"; errors=1; continue
    fi
    if older_than "$ROOT/$db/$name" "$MAX_AGE_HOURS"; then
      echo "$db: the last backup is $(age_hours "$ROOT/$db/$name") hours old ($name)"; errors=1
    fi
    if older_than "$STATE/verified-$db" "$MAX_TEST_AGE_HOURS"; then
      echo "$db: no backup passed the restore test in the last week"; errors=1
    fi
    if [[ -n "${BACKUP_REMOTE:-}" ]] && older_than "$STATE/offsite-$db" "$MAX_AGE_HOURS"; then
      echo "$db: no recent copy on the outside storage"; errors=1
    fi
  done
  if (( ! errors )); then echo "Backups are up to date."; fi
  return "$errors"
}

list() {
  local dir db name
  for dir in "$ROOT"/*/; do
    [[ -d "$dir" ]] || continue
    db=$(basename "$dir")
    for name in $(sets "$db"); do
      printf '%s  %s  %s\n' "$db" "$name" "$(du -sh "$dir$name" | cut -f1)"
    done
  done
}

# ------------------------------------------------------------------ restore
restore() {
  local db="${1:-}" name="${2:-}" dir new
  if [[ ! "$db" =~ $DB_NAME || ! "$name" =~ $SET_NAME || ! -d "$ROOT/$db/$name" ]]; then
    fail "no such backup: $db $name"
  fi
  dir="$ROOT/$db/$name" new="$db.restoring"
  lock
  (cd "$dir" && sha256sum --quiet -c SHA256SUMS) || fail "damaged backup"
  # Beside the current one, which is replaced only once everything is restored.
  trap 'dropdb --if-exists "$RESTORING" || true' EXIT
  RESTORING="$new"
  dropdb --if-exists "$new"
  createdb -T template0 "$new"
  pg_restore --exit-on-error --no-owner -d "$new" "$dir/db.dump"
  rm -rf "${FILESTORE:?}/${new:?}"
  mkdir -p "$FILESTORE/$new"
  tar -C "$FILESTORE/$new" --numeric-owner -xzpf "$dir/filestore.tar.gz"
  chown --reference="$(dirname "$FILESTORE")" "$FILESTORE" "$FILESTORE/$new"
  dropdb --if-exists --force "$db"
  psql -d postgres -qc "ALTER DATABASE \"$new\" RENAME TO \"$db\""
  rm -rf "${FILESTORE:?}/${db:?}"
  mv "$FILESTORE/$new" "$FILESTORE/$db"
  log "$db: restored from $name"
}

# ------------------------------------------------------------------ schedule
step() { "$0" "$@" & wait $! || log "$1 failed, see above"; }

test_due() {
  local db
  for db in $(databases); do
    if older_than "$STATE/verified-$db" "$TEST_EVERY_HOURS"; then return 0; fi
  done
  return 1
}

backup_due() {
  local db name
  for db in $(databases); do
    name=$(newest "$db")
    if [[ -z "$name" ]] || older_than "$ROOT/$db/$name" 24; then return 0; fi
  done
  return 1
}

schedule() {
  local time="${BACKUP_TIME:-02:30}" next
  trap 'exit 0' TERM INT
  log "every night at $time ($(date +%Z))"
  # At start, when a night was missed (server off) or on a new server.
  if backup_due; then step run nightly; fi
  while true; do
    if test_due; then step verify; fi
    next=$(date -d "today $time" +%s)
    if (( next <= $(date +%s) )); then next=$(date -d "tomorrow $time" +%s); fi
    sleep $(( next - $(date +%s) )) & wait $!
    step run nightly
  done
}

command="${1:-}"
if [[ $# -gt 0 ]]; then shift; fi
case "$command" in
  schedule|run|verify|check|list|restore|keep) "$command" "$@" ;;
  *) sed -n '2,13p' "$0"; exit 2 ;;
esac
