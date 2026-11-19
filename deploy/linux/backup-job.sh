#!/bin/sh
# Nightly consistent backup of the TWD document repository (Linux backend PC).
# Run by twd-backup.service as root, so it can stop and start the application.
#
# The application stops so the database and the files are captured at the same
# instant, and is started again whatever happened. Only after a successful
# restart is the new set verified and old ones pruned, so a failed night never
# deletes older backups. Exit code 1 marks the unit failed; `repository health`
# reports a stale backup the next morning.
set -u
APP_DIR="${APP_DIR:-/opt/twd-app/current}"
SERVICE_USER="${SERVICE_USER:-twdsvc}"
ACTOR_ID="${TWD_BACKUP_ACTOR:?Set TWD_BACKUP_ACTOR to the user id of an active TWD Admin}"

cd "$APP_DIR" || exit 1
repository() { runuser -u "$SERVICE_USER" -- /usr/bin/node scripts/repository.mjs "$@"; }

status=0
echo "Backup starting; stopping twd-descriptions and twd-app."
if systemctl stop twd-descriptions twd-app; then
	repository backup --apply --writes-stopped --actor "$ACTOR_ID" || { echo "BACKUP FAILED"; status=1; }
else
	echo "Could not stop the application; no backup was taken."
	status=1
fi
systemctl start twd-app twd-descriptions || { echo "RESTART FAILED: start twd-app manually now."; status=1; }

if [ "$status" -eq 0 ]; then
	if repository verify --latest && repository prune --apply; then
		echo "Backup verified; sets outside the retention policy pruned."
	else
		echo "VERIFY OR PRUNE FAILED: older sets were kept."
		status=1
	fi
fi
exit "$status"
