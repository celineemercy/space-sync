#!/usr/bin/env bash

set -Eeuo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

require_command docker
require_command gzip
require_command tar
require_environment

[[ "${1:-}" == "--confirm" ]] || fail 'Restore is destructive. Usage: restore.sh --confirm deploy/backups/<backup>.sql.gz[.age]'
backup_input="${2:-}"
[[ -n "${backup_input}" ]] || fail 'A backup file is required.'
[[ "${backup_input}" == *.sql.gz || "${backup_input}" == *.sql.gz.age ]] || fail 'Backup file must end with .sql.gz or .sql.gz.age.'

backup_dir="$(cd "${DEPLOY_DIR}/backups" 2>/dev/null && pwd)" || fail 'The backup directory does not exist.'
backup_path="$(cd "$(dirname "${backup_input}")" 2>/dev/null && pwd)/$(basename "${backup_input}")"
[[ "${backup_path}" == "${backup_dir}/"* ]] || fail 'The restore file must be inside deploy/backups.'
[[ -f "${backup_path}" ]] || fail "Backup file not found: ${backup_path}"

is_encrypted=0
age_identity=""
if [[ "${backup_path}" == *.sql.gz.age ]]; then
  is_encrypted=1
  require_command age
  age_identity="${BACKUP_AGE_IDENTITY_FILE:-$(read_env_value BACKUP_AGE_IDENTITY_FILE)}"
  [[ -n "${age_identity}" && -r "${age_identity}" ]] || fail 'Set BACKUP_AGE_IDENTITY_FILE to a readable age identity file to restore encrypted backups.'
  document_backup_path="${backup_path%.sql.gz.age}.documents.tar.gz.age"
else
  document_backup_path="${backup_path%.sql.gz}.documents.tar.gz"
fi
[[ -f "${document_backup_path}" ]] || fail "Document backup not found: ${document_backup_path}"

read_archive() {
  local path="$1"
  if [[ "${is_encrypted}" -eq 1 ]]; then
    age -d -i "${age_identity}" -- "${path}"
  else
    cat -- "${path}"
  fi
}

printf 'Verifying backup archives before stopping the API...\n'
read_archive "${backup_path}" | gzip -t || fail "Corrupted SQL archive: ${backup_path}"
read_archive "${document_backup_path}" | tar -tzf - >/dev/null || fail "Corrupted document archive: ${document_backup_path}"

printf 'Stopping API before restoring %s...\n' "${backup_path}"
compose stop server

printf 'Restoring %s into the configured space-sync database...\n' "${backup_path}"
read_archive "${backup_path}" | gzip -dc | compose exec -T db sh -c 'psql --single-transaction --set ON_ERROR_STOP=on --username="$POSTGRES_USER" "$POSTGRES_DB"'

printf 'Restoring private documents atomically...\n'
read_archive "${document_backup_path}" | gzip -dc | compose run --rm -T --no-deps --entrypoint sh server -c '
  set -eu
  staging="/app/private-documents/.restore-staging-$$"
  backup="/app/private-documents/.restore-old-$$"
  rm -rf "$staging" "$backup"
  mkdir -p "$staging" "$backup"
  tar -C "$staging" -xf -
  for entry in /app/private-documents/*; do
    [ -e "$entry" ] || continue
    mv "$entry" "$backup/"
  done
  for entry in "$staging"/*; do
    [ -e "$entry" ] || continue
    mv "$entry" /app/private-documents/
  done
  rm -rf "$staging" "$backup"
'

printf 'Flushing Redis state...\n'
compose exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli FLUSHDB >/dev/null' || true

printf 'Restore completed. Starting the API...\n'
compose start server
server_container="$(compose ps -q server)"
[[ -n "${server_container}" ]] || fail 'API container was not found after restore.'
wait_for_health "${server_container}" server
