#!/usr/bin/env bash
# Prepare a local Build Output API directory. Never contact Vercel or deploy.
set -euo pipefail
umask 077
if [[ $# != 2 || ! $1 =~ ^[0-9a-f]{40}$ || ! $2 =~ ^[0-9a-f]{64}$ ]]; then
  echo 'Usage: bash tools/stage-vercel.sh REVIEWED_COMMIT HTML_SHA256' >&2
  exit 1
fi
revision=$(git rev-parse HEAD)
changes=$(git status --porcelain --untracked-files=all)
if [[ $revision != "$1" || -n $changes ]]; then
  echo 'Use a clean checkout of the reviewed commit.' >&2
  exit 1
fi
if [[ ! -f dist/index.html || -L dist || -L dist/index.html ]]; then
  echo 'Build the standalone dashboard first.' >&2
  exit 1
fi

site=$(mktemp -d /tmp/cleanclone-site.XXXXXXXX)
trap 'rm -rf -- "$site"' EXIT
output=$site/.vercel/output
mkdir -p "$output/static"
printf '%s\n' '{"version":3}' > "$output/config.json"
install -m 0644 dist/index.html "$output/static/index.html"
printf '%s  %s\n' "$2" "$output/static/index.html" | sha256sum --check --status || {
  echo 'Staged dashboard differs from the reviewed checksum.' >&2
  exit 1
}
trap - EXIT
printf '%s\n' "$site"
