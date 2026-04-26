#!/usr/bin/env bash
# ============================================================
# FIELDMATE BETA 1 — Weekly NAS Snapshot
# Mirrors the live NAS tree into a date-stamped folder under
# /mnt/nas/FieldMate BETA/backups/YYYY-MM-DD/ using rsync.
# ============================================================

set -euo pipefail

NAS_ROOT="/mnt/nas/FieldMate BETA"
BACKUPS_DIR="${NAS_ROOT}/backups"
STAMP="$(date +%Y-%m-%d)"
DEST="${BACKUPS_DIR}/${STAMP}"
LOG_FILE="${BACKUPS_DIR}/backup.log"

mkdir -p "${DEST}"
touch    "${LOG_FILE}"

echo "[$(date -Iseconds)] ▶ Starting weekly backup → ${DEST}" | tee -a "${LOG_FILE}"

# rsync flags:
#   -a  archive (perms, times, symlinks, recursion)
#   -h  human-readable sizes
#   --delete  mirror semantics (drop files removed since last run)
#   --exclude  skip the backups dir itself (no recursion bomb) and temp churn
rsync -ah --delete \
  --exclude="backups/" \
  --exclude="*/temp/" \
  --exclude=".DS_Store" \
  --exclude="*.partial" \
  --log-file="${LOG_FILE}" \
  "${NAS_ROOT}/" "${DEST}/"

echo "[$(date -Iseconds)] ✓ Backup complete: ${DEST}" | tee -a "${LOG_FILE}"

# ── Optional: prune snapshots older than 60 days ──────────────
# find "${BACKUPS_DIR}" -mindepth 1 -maxdepth 1 -type d -mtime +60 -exec rm -rf {} +

# ============================================================
# CRONTAB INSTALLATION (Super Admin, run once on the Ubuntu/Debian host)
# ------------------------------------------------------------
#   sudo chmod +x /opt/fieldmate/backup.cron.sh
#   sudo crontab -e
#
# Then append the following line — runs every Sunday at 03:00 AM:
#
#   0 3 * * 0 /opt/fieldmate/backup.cron.sh >> "/mnt/nas/FieldMate BETA/backups/backup.log" 2>&1
#
# Verify:
#   sudo crontab -l
#   tail -f "/mnt/nas/FieldMate BETA/backups/backup.log"
# ============================================================
