#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

scope="${1:-}"
case "$scope" in
  hosting|firestore|functions) only="$scope" ;;
  all) only="firestore,functions,hosting" ;;
  *)
    echo "Usage: $0 {hosting|firestore|functions|all}" >&2
    exit 2
    ;;
esac

project="${FIREBASE_PROJECT_ID:-}"
confirmation="${CONFIRM_PRODUCTION_DEPLOY:-}"

if [[ -z "$project" ]]; then
  echo "Refusing to deploy: set FIREBASE_PROJECT_ID to the exact Firebase project ID." >&2
  exit 1
fi

if [[ "$project" == demo-* ]]; then
  echo "Refusing to deploy to reserved emulator project '$project'." >&2
  exit 1
fi

if [[ "$confirmation" != "$project" ]]; then
  echo "Refusing production deployment to '$project'." >&2
  echo "Set CONFIRM_PRODUCTION_DEPLOY='$project' after verifying the target." >&2
  exit 1
fi

if [[ "$scope" == "hosting" || "$scope" == "all" ]]; then
  npm run build:hosting
fi

echo "Deploying '$only' to explicitly confirmed project '$project'."
exec npx firebase deploy --only "$only" --project "$project"
