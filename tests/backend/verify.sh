#!/usr/bin/env bash
# Run from the repository root against an isolated, seeded local Supabase.
set -euo pipefail
export NEXT_TELEMETRY_DISABLED=1 WRANGLER_SEND_METRICS=false
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
: "${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:?Set the local publishable key before building}"

server_pid=
stop_server() {
  if [[ -n "$server_pid" ]]; then
    kill -TERM "$server_pid" 2>/dev/null || true
    wait "$server_pid" || true
    server_pid=
  fi
}
trap stop_server EXIT

verify() {
  local runtime=$1 port=$2 browser_script=$3
  shift 3
  "$@" &
  server_pid=$!
  for _ in {1..60}; do
    kill -0 "$server_pid"
    if [[ $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/api/v1/me") == 401 ]]; then
      BACKEND_RUNTIME="$runtime" npm test
      npm run "$browser_script" -- --trace off
      stop_server
      return
    fi
    sleep 1
  done
  echo "No response from $runtime" >&2
  exit 1
}

# Los mocks no pueden llegar a ningún paquete de producción.
assert_no_mocks() {
  if grep -rlE --exclude="*.map" "mock-token|scopelock\.mock|scopelock\.test" "$@"; then
    echo "Mocks found in a production build" >&2
    exit 1
  fi
}

npm run typecheck
npm run compat
npm run build
assert_no_mocks .next/static .next/server
verify next 3000 test:integration node_modules/.bin/next start -H 127.0.0.1 -p 3000
npm run build:worker
assert_no_mocks dist
verify worker 8787 test:integration:worker node_modules/.bin/vite preview --host 127.0.0.1 --port 8787 --strictPort
