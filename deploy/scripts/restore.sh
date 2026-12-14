#!/usr/bin/env bash

set -Eeuo pipefail
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

require_command docker
require_command gzip
require_environment

[[ "${1:-}" == "--confirm" ]] || fail 'Restore is destructive. Usage: restore.sh --confirm deploy/backups/<backup>.sql.gz'
backup_input="${2:-}"
[[ -n "${backup_input}" ]] || fail 'A backup file is required.'

backup_dir="$(cd "${DEPLOY_DIR}/backups" 2>/dev/null && pwd)" || fail 'The backup directory does not exist.'
backup_path="$(cd "$(dirname "${backup_input}")" 2>/dev/null && pwd)/$(basename "${backup_input}")"
[[ "${backup_path}" == "${backup_dir}/"* ]] || fail 'The restore file must be inside deploy/backups.'
[[ -f "${backup_path}" ]] || fail "Backup file not found: ${backup_path}"
document_backup_path="${backup_path%.sql.gz}.documents.tar.gz"
[[ -f "${document_backup_path}" ]] || fail "Document backup not found: ${document_backup_path}"

printf 'Stopping API before restoring %s...\n' "${backup_path}"
compose stop server
printf 'Restoring %s into the configured space-sync database...\n' "${backup_path}"
gzip -dc -- "${backup_path}" | compose exec -T db sh -c 'psql --set ON_ERROR_STOP=on --username="$POSTGRES_USER" "$POSTGRES_DB"'
gzip -dc -- "${document_backup_path}" | compose run --rm -T --no-deps --entrypoint sh server -c 'find /app/private-documents -mindepth 1 -delete && tar -C /app/private-documents -xf -'
printf 'Restore completed. Starting the API...\n'
compose start server
