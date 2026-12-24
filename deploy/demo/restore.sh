#!/usr/bin/env bash
# Puts a database and its attached files back as they were in a backup. On the server:
#   bash deploy/demo/restore.sh                     list the backups
#   bash deploy/demo/restore.sh DATABASE BACKUP     restore one, after a backup of the current state
# Everything entered since that backup is lost from the running system (but kept in the new backup).
set -euo pipefail
cd "$(dirname "$0")"
[[ -f runtime/compose.env ]] || { echo "Nothing deployed here yet (runtime/compose.env is missing)." >&2; exit 1; }
source runtime/compose.env
tool() { docker compose run --rm -T "$@" </dev/null; }  # not the terminal's input: it is for the confirmation below

if [[ $# -ne 2 ]]; then
  tool backup list
  exit 0
fi
db="$1" set_name="$2"
sets=$(tool backup list)
if [[ $'\n'"${sets}" != *$'\n'"${db}  ${set_name}  "* ]]; then
  echo "No such backup: ${db} ${set_name}. Run this script without arguments for the list." >&2
  exit 1
fi

if [[ "${CONFIRM:-}" != "${db}" ]]; then
  read -r -p "This replaces ${db} on ${COMPOSE_PROJECT_NAME} with ${set_name}. Type ${db} to go on: " answer
  [[ "${answer}" == "${db}" ]] || { echo "Nothing changed."; exit 1; }
fi

# Odoo stops first, so that nothing is entered between the backup of the current state and the restore.
trap 'docker compose start odoo frontend' EXIT
docker compose stop frontend odoo
tool -e BACKUP_PIN="${set_name}" backup run before-restore
tool restore restore "${db}" "${set_name}"
echo "${db} is back to ${set_name}."
