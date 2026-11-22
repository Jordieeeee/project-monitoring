#!/usr/bin/env bash
# Builds the Windows TEST package on the development Mac.
#
#   bash deploy/windows-test/make-package.sh
#
# Produces a folder (default ~/Desktop/TWD-Windows-Test) holding:
#   app.zip         the built app plus Windows (x64) libraries, ready to run
#   twd-test.dump   a copy of this Mac's database (real accounts and records)
#   Uploads/        a copy of this Mac's uploaded files
#   setup.bat/.ps1, start.bat, cleanup.bat/.ps1, README.txt
#
# This is for trying the system on one Windows PC at http://localhost:3000.
# It is NOT the office server install: that is deploy/README.md.
#
# Options (environment variables):
#   OUT=<folder>        where the package goes (must not exist yet)
#   SITE_URL=<origin>   address people will type (default http://localhost:3000).
#                       It is fixed into the app when it is built.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/deploy/windows-test"
OUT="${OUT:-$HOME/Desktop/TWD-Windows-Test}"
SITE_URL="${SITE_URL:-http://localhost:3000}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cd "$REPO"
[ -e "$OUT" ] && { echo "$OUT already exists. Move or delete it first."; exit 1; }
[ -f .env.local ] || { echo "No .env.local in $REPO: the database copy needs DATABASE_URL."; exit 1; }
command -v pg_dump >/dev/null || { echo "pg_dump is not installed."; exit 1; }

# Read two values from .env.local without printing them.
env_value() {
	node -e "require('dotenv').config({path:'.env.local',quiet:true});process.stdout.write(process.env[process.argv[1]]||'')" "$1"
}
DB_URL="$(env_value DATABASE_URL)"
UPLOADS="$(env_value DOCUMENT_STORAGE_ROOT)"
[ -n "$DB_URL" ] || { echo "DATABASE_URL is empty in .env.local."; exit 1; }

echo "1/6 Copying the project to a private build folder"
mkdir -p "$WORK/build" "$WORK/app"
# Tracked and new files, minus any deleted in the working tree.
git ls-files -co --exclude-standard | while IFS= read -r f; do [ -e "$f" ] && printf '%s\n' "$f"; done > "$WORK/files.txt"
rsync -a --files-from="$WORK/files.txt" ./ "$WORK/build/"
cp .env.local "$WORK/build/.env.local"

echo "2/6 Installing build tools (Mac)"
(cd "$WORK/build" && npm ci --prefer-offline --no-audit --no-fund --loglevel=error)

echo "3/6 Building the app for $SITE_URL"
(cd "$WORK/build" && NEXT_PUBLIC_SITE_URL="$SITE_URL" npm run build)

echo "4/6 Assembling the app with Windows x64 libraries"
cd "$WORK/build"
cp package.json package-lock.json next.config.ts tsconfig.json "$WORK/app/"
rsync -a --exclude cache --exclude dev .next "$WORK/app/"
rsync -a public scripts prisma "$WORK/app/"
rsync -a --exclude __tests__ lib "$WORK/app/"
# Production libraries only, with the Windows builds of the native ones
# (Next's compiler, sharp for images). Install scripts are skipped: the only
# one is `prisma generate`, whose output is copied from the Mac build because
# it is the same on every OS (WebAssembly, no native engine).
(cd "$WORK/app" && npm ci --omit=dev --os=win32 --cpu=x64 --ignore-scripts --no-audit --no-fund --loglevel=error)
rsync -a node_modules/.prisma "$WORK/app/node_modules/"
rm -rf "$WORK/app/node_modules/.bin"   # symlinks; start.bat runs Next directly
for need in @next/swc-win32-x64-msvc @img/sharp-win32-x64 .prisma/client dotenv pg next; do
	[ -d "$WORK/app/node_modules/$need" ] || { echo "Missing node_modules/$need in the package."; exit 1; }
done
cd "$REPO"

echo "5/6 Copying the database and uploaded files"
mkdir -p "$OUT"
pg_dump -Fc --no-owner --no-privileges -f "$OUT/twd-test.dump" "$DB_URL"
if [ -n "$UPLOADS" ] && [ -d "$UPLOADS" ]; then
	rsync -a "$UPLOADS/" "$OUT/Uploads/"
else
	mkdir -p "$OUT/Uploads"
	echo "   (no uploads folder found; existing files will show as unavailable)"
fi

echo "6/6 Zipping"
(cd "$WORK/app" && zip -rq "$OUT/app.zip" .)
# Windows scripts need CRLF line endings.
for f in setup.ps1 setup.bat start.bat cleanup.ps1 cleanup.bat README.txt; do
	sed 's/\r$//; s/$/\r/' "$HERE/$f" > "$OUT/$f"
done

echo
echo "Done: $OUT ($(du -sh "$OUT" | cut -f1))"
echo "It contains real accounts and records. Delete it from the other PC after testing."
