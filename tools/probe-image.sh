#!/usr/bin/env bash
# Linux only. Import local system binaries without a build context or network.
set -euo pipefail
runtime=$(readlink -f /usr/bin/node)
npm_root=$(dirname "$(dirname "$(readlink -f /usr/bin/npm)")")
test -f "$npm_root/package.json"
test -f "$npm_root/bin/npm-cli.js"
test "$("$runtime" -p 'process.versions.node.split(".")[0]')" = 24
test "$(podman --remote=false info --format '{{.Host.Security.Rootless}}')" = true
libraries=$(ldd "$runtime" /bin/sh | awk '/=> \// {print $3} /^\s*\// && /ld-linux/ {print $1}' | sort -u)
test -n "$libraries"
mapfile -t paths < <(printf '%s\n' "$libraries" | sed 's|^/||')
# Archive only the system runtime, shell and the installed npm distribution.
tar -C / --dereference -cf - --transform="s|^${runtime#/}$|usr/bin/node|" \
  --transform="s|^${npm_root#/}|opt/npm|" \
  "${runtime#/}" bin/sh "${npm_root#/}" "${paths[@]}" \
  | podman --remote=false import -
