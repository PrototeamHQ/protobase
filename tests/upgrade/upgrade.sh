#!/usr/bin/env bash
# Upgrades tests/upgrade/app from the Protobase of one checkout to this checkout's, as an app upgrades, and fails when a
# migration fails, `protobase doctor` then reports an error, or the upgraded app does not start as its image runs it. The
# app is seeded on the empty database DATABASE_URL names with the first checkout's CLI, from that checkout's copy of the
# app when it has one, then takes this checkout's copy of the app and is upgraded with this checkout's CLI. Its bundle
# is then migrated and served by the executable the image runs, built from this checkout (scripts/serve-executable),
# which must find the database current and answer its health probe. Each checkout needs its dependencies installed.
#
#   DATABASE_URL=postgres://... tests/upgrade/upgrade.sh <checkout of the version to upgrade from> <serve executable>
set -euo pipefail

usage='usage: DATABASE_URL=<url> tests/upgrade/upgrade.sh <checkout of the version to upgrade from> <serve executable>'
from=$(cd "${1:?$usage}" && pwd)
serve=$(realpath "${2:?$usage}")
to=$(cd "$(dirname "$0")/../.." && pwd)
: "${DATABASE_URL:?set DATABASE_URL to an empty database}"
# A throwaway secret: sign-in needs one to load, and nothing signs in.
PROTOBASE_SECRET=$(openssl rand -base64 32)
export DATABASE_URL PROTOBASE_SECRET

app=$(mktemp -d)
server=
trap '[ -z "$server" ] || kill "$server" 2>/dev/null; rm -rf "$app"' EXIT

# Each Protobase records its own steps in protobase.snapshot.json, which `migrate` applies with the app's migrations.
upgrade() {
  local cli=$1/packages/cli/bin/protobase-source.mjs
  (cd "$app" && bun "$cli" migration && bun "$cli" migrate)
}

seed=$from/tests/upgrade/app
if [ ! -d "$seed" ]; then seed=$to/tests/upgrade/app; fi
cp -R "$seed/." "$app"
echo "Seeding the app with the Protobase of $(git -C "$from" rev-parse --short HEAD)"
upgrade "$from"

# The migrations and the snapshot the seeding wrote stay, as an app keeps those it committed.
cp -R "$to/tests/upgrade/app/." "$app"
echo "Upgrading the app to the Protobase of $(git -C "$to" rev-parse --short HEAD)"
upgrade "$to"
(cd "$app" && bun "$to/packages/cli/bin/protobase-source.mjs" doctor)

echo "Serving the upgraded app as its image runs it"
(cd "$app" && bun "$to/packages/cli/bin/protobase-source.mjs" build --out dist)
migrated=$("$serve" migrate "$app/dist")
if [ "$migrated" != 'the database is up to date' ]; then
  echo "The runtime found the upgraded database behind its bundle: $migrated" >&2
  exit 1
fi
port=$(bun -e "const server = require('node:net').createServer().listen(0, () => { console.log(server.address().port); server.close() })")
PORT=$port PROTOBASE_URL=http://localhost:$port "$serve" "$app/dist" &
server=$!
# A start takes seconds; one that has not answered within a minute, or exited, fails.
for _ in $(seq 60); do
  if curl --silent --fail "http://localhost:$port/health"; then echo; exit 0; fi
  kill -0 "$server" 2>/dev/null || { echo "The runtime exited before it answered its health probe" >&2; exit 1; }
  sleep 1
done
echo "The runtime did not answer its health probe within a minute" >&2
exit 1
