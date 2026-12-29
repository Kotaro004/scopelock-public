#!/usr/bin/env bash
# Run only on a disposable Docker runner. No Supabase account or project link.
set -euo pipefail
cd "$(dirname "$0")/../.."
export NEXT_TELEMETRY_DISABLED=1 WRANGLER_SEND_METRICS=false
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID

# Don't inherit a developer's .temp metadata, local database or seed overrides.
workdir=$(mktemp -d)
# The CLI truncates project IDs to 40 characters. A longer one breaks the lookup and the cleanup below.
project="scopelock-ci-$(node -p 'crypto.randomUUID().slice(0, 8)')"
mkdir "$workdir/supabase"
cp -R supabase/migrations supabase/seed.sql "$workdir/supabase/"
sed "s/^project_id = .*/project_id = \"$project\"/" supabase/config.toml > "$workdir/supabase/config.toml"
grep -Fxq "project_id = \"$project\"" "$workdir/supabase/config.toml"

cli() {
  npm exec --yes --package=supabase@3.8.0 -- supabase "$@" --workdir "$workdir"
}
cleanup() {
  cli stop --project-id "$project" --no-backup
}
trap cleanup EXIT
# The CLI's startup summary contains local credentials. Never print it in CI.
cli start -x studio,storage-api,realtime,edge-runtime,logflare,vector,imgproxy,mailpit,postgres-meta,supavisor >/dev/null
test "$(docker inspect -f '{{.State.Running}}' "supabase_kong_$project")" = true
key=$(cli status -o env --override-name auth.publishable_key=LOCAL_KEY |
  sed -n 's/^LOCAL_KEY="\([^"]*\)"$/\1/p')
[[ "$key" == sb_publishable_* ]] || { echo "Missing local publishable key" >&2; exit 1; }
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$key"
curl --noproxy '*' -fsS -H "apikey: $key" http://127.0.0.1:54321/auth/v1/health >/dev/null
bash tests/backend/verify.sh
