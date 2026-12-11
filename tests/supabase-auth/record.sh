#!/usr/bin/env bash
# Records what tests/supabase-auth/ replays (tests/supabase-auth/recording/) from Supabase's own images: starts them
# with stack.sh, records the roles, the auth schema and the SQL Supabase Auth runs for each action, and removes them.
# By hand only, never in CI: see docs/supabase-auth-recording.md.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
name=supabase-auth-record-$$
trap '"$here/stack.sh" stop "$name"' EXIT
# A failed start stops here: `eval` of an empty substitution would succeed.
stack=$("$here/stack.sh" start "$name")
set -a
eval "$stack"
set +a
bun "$here/recorder/record.ts" "$name-db"
