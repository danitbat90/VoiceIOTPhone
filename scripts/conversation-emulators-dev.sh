#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ -f "$HOME/.nvm/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.nvm/nvm.sh"
  nvm use 22 >/dev/null 2>&1 || true
fi

if [[ -f .env ]]; then
  # shellcheck disable=SC1091
  set -a
  source .env
  set +a
fi

mkdir -p .emulator-data

# Always the demo project, even when .env contains the hosted project id.
PROJECT_ID="demo-voice-iot-waiter"
export FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"
export FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"
export GCLOUD_PROJECT="$PROJECT_ID"
export GOOGLE_CLOUD_PROJECT="$PROJECT_ID"
export FIREBASE_PROJECT="$PROJECT_ID"
export VITE_FIREBASE_PROJECT_ID="$PROJECT_ID"
export VITE_USE_FIREBASE_EMULATORS="true"

node scripts/assert-local-emulator-isolation.mjs

if ! command -v lsof >/dev/null 2>&1; then
  echo "Cannot run emulator preflight: lsof is required." >&2
  exit 1
fi

for endpoint in "Emulator UI:4000" "Functions:5001" "Firestore:8080" "Auth:9099"; do
  name="${endpoint%%:*}"
  port="${endpoint##*:}"
  if listener="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null)" && [[ -n "$listener" ]]; then
    echo "$name port $port is already in use; refusing to start a second or partial emulator stack." >&2
    echo "$listener" >&2
    exit 1
  fi
done

LOCK_DIR=".emulator-data/conversation-emulators.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  existing_pid="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
  if [[ "$existing_pid" =~ ^[0-9]+$ ]] && kill -0 "$existing_pid" 2>/dev/null; then
    echo "Conversation emulator stack is already running (PID $existing_pid)." >&2
    exit 1
  fi
  echo "Removing stale emulator lock."
  rm -rf "$LOCK_DIR"
  mkdir "$LOCK_DIR"
fi
echo "$$" > "$LOCK_DIR/pid"

BOOTSTRAP_PID=""

cleanup() {
  if [[ -n "$BOOTSTRAP_PID" ]]; then
    kill "$BOOTSTRAP_PID" 2>/dev/null || true
  fi
  rm -rf "$LOCK_DIR"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "Starting bootstrap watcher (auto-seeds local Auth and empty Firestore)..."
node scripts/bootstrap-emulator.mjs &
BOOTSTRAP_PID=$!

echo "Starting Auth + Firestore + Functions emulators (Ctrl+C exports to .emulator-data/)..."
npx firebase emulators:start \
  --only auth,firestore,functions \
  --project "$PROJECT_ID" \
  --import=./.emulator-data \
  --export-on-exit=./.emulator-data
