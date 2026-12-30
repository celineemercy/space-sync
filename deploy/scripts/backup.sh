#!/usr/bin/env bash

set -Eeuo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

require_command docker
require_command gzip
require_environment

umask 077
backup_dir="${DEPLOY_DIR}/backups"
mkdir -p "${backup_dir}"
chmod 700 "${backup_dir}"

timestamp="$(date -u +'%Y%m%dT%H%M%SZ')"
age_recipient="$(read_env_value BACKUP_AGE_RECIPIENT)"
if [[ -n "${age_recipient}" ]]; then
  require_command age
  backup_path="${backup_dir}/space-sync-${timestamp}.sql.gz.age"
  document_backup_path="${backup_dir}/space-sync-${timestamp}.documents.tar.gz.age"
else
  backup_path="${backup_dir}/space-sync-${timestamp}.sql.gz"
  document_backup_path="${backup_dir}/space-sync-${timestamp}.documents.tar.gz"
fi
temporary_path="${backup_path}.partial"
document_temporary_path="${document_backup_path}.partial"

cleanup() {
  rm -f -- "${temporary_path}" "${document_temporary_path}"
}
trap cleanup EXIT

if [[ -n "${age_recipient}" ]]; then
  compose exec -T db sh -c 'pg_dump --clean --if-exists --no-owner --no-privileges --username="$POSTGRES_USER" "$POSTGRES_DB"' \
    | gzip -9 | age -r "${age_recipient}" > "${temporary_path}"
  chmod 600 "${temporary_path}"
  mv -- "${temporary_path}" "${backup_path}"
  compose exec -T server tar --exclude='./staging' -C /app/private-documents -czf - . \
    | age -r "${age_recipient}" > "${document_temporary_path}"
  chmod 600 "${document_temporary_path}"
  mv -- "${document_temporary_path}" "${document_backup_path}"
else
  compose exec -T db sh -c 'pg_dump --clean --if-exists --no-owner --no-privileges --username="$POSTGRES_USER" "$POSTGRES_DB"' \
    | gzip -9 > "${temporary_path}"
  chmod 600 "${temporary_path}"
  mv -- "${temporary_path}" "${backup_path}"
  compose exec -T server tar --exclude='./staging' -C /app/private-documents -czf - . > "${document_temporary_path}"
  chmod 600 "${document_temporary_path}"
  mv -- "${document_temporary_path}" "${document_backup_path}"
fi

retention_days="$(read_env_value BACKUP_RETENTION_DAYS)"
retention_days="${retention_days:-14}"
[[ "${retention_days}" =~ ^[0-9]+$ ]] || fail 'BACKUP_RETENTION_DAYS must be a non-negative integer.'
find "${backup_dir}" -maxdepth 1 -type f \( -name 'space-sync-*.sql.gz' -o -name 'space-sync-*.sql.gz.age' \) -mtime "+${retention_days}" -delete
find "${backup_dir}" -maxdepth 1 -type f \( -name 'space-sync-*.documents.tar.gz' -o -name 'space-sync-*.documents.tar.gz.age' \) -mtime "+${retention_days}" -delete

printf 'Backup written to %s\n' "${backup_path}"
