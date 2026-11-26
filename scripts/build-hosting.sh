#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ -f "$HOME/.nvm/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.nvm/nvm.sh"
  nvm use 22 >/dev/null
fi

if [[ "$(node --version)" != v22.* ]]; then
  echo "Node.js 22 is required to build hosting (found $(node --version))." >&2
  exit 1
fi

# Git Bash/MSYS rewrites leading-/ args into Windows paths (e.g. /device/ → C:/…/device/).
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL='*'

echo "Building manager console (base=/manager/)..."
npm run build --workspace manager-console -- --base=/manager/

echo "Building guest web (base=/g/)..."
npm run build --workspace guest-web -- --base=/g/

echo "Assembling firebase-hosting/..."
rm -rf firebase-hosting
mkdir -p firebase-hosting/manager firebase-hosting/g
cp -R apps/manager-console/dist/. firebase-hosting/manager/
cp -R apps/guest-web/dist/. firebase-hosting/g/

cat > firebase-hosting/index.html <<'HTML'
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Voice IoT Waiter</title>
    <style>
      :root { color: #16363a; font-family: Georgia, serif; background: #f7f4ee; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 1.5rem; }
      main {
        width: min(100%, 420px); background: #fff; border-radius: 24px; padding: 2rem 1.5rem;
        box-shadow: 0 18px 50px rgba(22, 54, 58, 0.08);
      }
      h1 { margin: 0 0 0.5rem; font-size: 1.8rem; color: #0b5553; }
      p { margin: 0 0 1.25rem; color: #5f6f72; font-family: system-ui, sans-serif; }
      a {
        display: block; text-align: center; text-decoration: none; background: #0b5553; color: #fff;
        font-family: system-ui, sans-serif; font-weight: 700; padding: 0.9rem 1rem; border-radius: 12px;
        margin-bottom: 0.65rem;
      }
      a.secondary { background: #fff; color: #0b5553; border: 1px solid #0b5553; }
    </style>
  </head>
  <body>
    <main>
      <h1>Voice IoT Waiter</h1>
      <p>Restaurant operations for guests and staff.</p>
      <a href="/manager/">Open control platform</a>
    </main>
  </body>
</html>
HTML

echo "Hosting bundle ready at firebase-hosting/"
