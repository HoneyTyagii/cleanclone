#!/usr/bin/env bash
# Run from the source root. Publish the directory only after both builds succeed.
set -euo pipefail
export LC_ALL=C
output=${1:-release}
if [[ -e "$output" || -L "$output" ]]; then
  echo 'Use a new output directory. Existing artifacts are preserved.' >&2
  exit 1
fi
stage=$(mktemp -d -- "$(dirname -- "$output")/.cleanclone-release.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT

# Explicit public inventory. Never walk the checkout or follow local links.
while IFS= read -r file; do
  if [[ ! "$file" =~ ^[a-zA-Z0-9_.@/-]+$ || "$file" == /* || "$file" == *..* ||
        ! -f "$file" || "$(realpath -- "$file")" != "$(pwd -P)/$file" ]]; then
    echo 'Invalid release input. Review tools/release-files.txt.' >&2
    exit 1
  fi
done < tools/release-files.txt

tar --create --format=gnu --mtime=@0 --owner=0 --group=0 --numeric-owner \
  --mode='u=rwX,go=rX' --no-recursion --hard-dereference \
  --transform='s,^,cleanclone/,' --verbatim-files-from --files-from=tools/release-files.txt \
  | gzip -n -9 > "$stage/cleanclone-source.tar.gz"
node src/dashboard/build.js "$stage"
(
  cd "$stage"
  sha256sum cleanclone-source.tar.gz index.html > SHA256SUMS
  sha256sum --check SHA256SUMS
)
mv -T -- "$stage" "$output"
