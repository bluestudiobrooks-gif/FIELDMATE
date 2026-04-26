#!/usr/bin/env bash
# ============================================================
# FIELDMATE BETA 1 — Release Packager
# Cleans heavy build artifacts, tars the project (excluding
# .git and .env), and prints the exact scp + remote commands
# to ship it to the staging VM.
# ============================================================

set -euo pipefail

# ── Config ──────────────────────────────────────────────────
ARCHIVE_NAME="fieldmate_beta1_release.tar.gz"
REMOTE_IP="192.168.18.100"
REMOTE_USER="${REMOTE_USER:-fieldmate}"
REMOTE_PATH="${REMOTE_PATH:-/home/${REMOTE_USER}/fieldmate}"

# Resolve to the directory this script lives in (project root).
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_NAME="$(basename "$PROJECT_ROOT")"

cd "$PROJECT_ROOT"

# ── Pretty printers ─────────────────────────────────────────
c_blue()  { printf "\033[1;34m%s\033[0m\n" "$1"; }
c_green() { printf "\033[1;32m%s\033[0m\n" "$1"; }
c_dim()   { printf "\033[2m%s\033[0m\n"   "$1"; }
c_yellow(){ printf "\033[1;33m%s\033[0m\n" "$1"; }

c_blue "▶ Fieldmate Beta 1 — Release Packager"
c_dim  "  Project root: $PROJECT_ROOT"

# ── 1) Clean heavy artifacts (frontend + backend) ───────────
c_blue "▶ [1/3] Cleaning heavy build artifacts…"

clean_paths=(
  "node_modules"
  ".next"
  "dist"
  "build"
  "coverage"
  "web/node_modules"
  "web/.next"
  "web/dist"
  "web/build"
  "web/.turbo"
)

for p in "${clean_paths[@]}"; do
  if [ -e "$p" ]; then
    c_dim "  rm -rf $p"
    rm -rf "$p"
  fi
done

c_green "  ✓ Workspace cleaned."

# ── 2) Pre-flight: refuse to ship secrets ───────────────────
c_blue "▶ [2/3] Checking for secrets…"

# The tar excludes .env files anyway, but warn loudly if present.
if find . -type f \( -name ".env" -o -name ".env.*" \) \
        ! -path "./.git/*" ! -path "*/node_modules/*" 2>/dev/null | grep -q .; then
  c_yellow "  ! .env file(s) detected — they WILL be excluded from the archive."
fi

# ── 3) Build the archive ────────────────────────────────────
c_blue "▶ [3/3] Building archive…"

# Remove a stale archive sitting at root (would otherwise self-include).
rm -f "$ARCHIVE_NAME"

# Tar from the parent directory so the archive contains a top-level
# folder named after the project (cleaner extraction on the VM).
tar \
  --exclude="${PROJECT_NAME}/.git" \
  --exclude="${PROJECT_NAME}/.env" \
  --exclude="${PROJECT_NAME}/.env.*" \
  --exclude="${PROJECT_NAME}/web/.env" \
  --exclude="${PROJECT_NAME}/web/.env.*" \
  --exclude="${PROJECT_NAME}/node_modules" \
  --exclude="${PROJECT_NAME}/web/node_modules" \
  --exclude="${PROJECT_NAME}/.next" \
  --exclude="${PROJECT_NAME}/web/.next" \
  --exclude="${PROJECT_NAME}/dist" \
  --exclude="${PROJECT_NAME}/web/dist" \
  --exclude="${PROJECT_NAME}/${ARCHIVE_NAME}" \
  --exclude=".DS_Store" \
  -czf "${PROJECT_ROOT}/${ARCHIVE_NAME}" \
  -C "$(dirname "$PROJECT_ROOT")" \
  "$PROJECT_NAME"

ARCHIVE_PATH="${PROJECT_ROOT}/${ARCHIVE_NAME}"
ARCHIVE_SIZE=$(du -h "$ARCHIVE_PATH" | awk '{print $1}')
c_green "  ✓ Archive ready: $ARCHIVE_PATH ($ARCHIVE_SIZE)"

# ── Instructions ────────────────────────────────────────────
echo
c_blue "════════════════════════════════════════════════════════════"
c_blue "  NEXT STEPS — Ship to staging VM ($REMOTE_IP)"
c_blue "════════════════════════════════════════════════════════════"
echo

c_yellow "1) Copy the archive to the VM:"
echo "   scp \"$ARCHIVE_PATH\" $REMOTE_USER@$REMOTE_IP:~/"
echo

c_yellow "2) SSH into the VM:"
echo "   ssh $REMOTE_USER@$REMOTE_IP"
echo

c_yellow "3) On the VM — extract and prepare:"
cat <<EOF
   mkdir -p $REMOTE_PATH
   tar -xzf ~/$ARCHIVE_NAME -C $REMOTE_PATH --strip-components=1
   cd $REMOTE_PATH

   # Restore secrets (.env was excluded for safety) before booting:
   cp .env.example .env       # then edit with the real values
   # cp web/.env.example web/.env
EOF
echo

c_yellow "4) Boot the stack with Docker Compose:"
cat <<EOF
   docker compose pull
   docker compose build
   docker compose up -d
   docker compose ps
   docker compose logs -f --tail=100
EOF
echo

c_yellow "5) (Optional) Run Prisma migrations after the DB container is up:"
cat <<EOF
   docker compose exec api npx prisma migrate deploy
EOF
echo

c_green "✓ Done. Archive: $ARCHIVE_PATH"
