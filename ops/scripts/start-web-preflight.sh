#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
preflight_dir="$HOME/Proyectos/insignia-supabase-preflight"

bash "$repo_dir/ops/scripts/verify-supabase-preflight.sh"
key=$(
  cd "$preflight_dir"
  env -u SUPABASE_STACK CI=1 ./node_modules/.bin/supabase status -o json |
    node -e 'let data = ""; process.stdin.on("data", (chunk) => data += chunk); process.stdin.on("end", () => {
      try {
        const key = JSON.parse(data).PUBLISHABLE_KEY;
        if (typeof key !== "string" || !key.startsWith("sb_publishable_")) throw new Error();
        process.stdout.write(key);
      } catch {
        console.error("Supabase no devolvió una clave publicable local.");
        process.exitCode = 1;
      }
    });'
)
cd "$repo_dir"
if [[ "${1:-}" == '--crear-cuenta' ]]; then
  read -r -p 'Correo de prueba (insignia-<nombre>@example.com): ' fixture_email
  read -rs -p 'Contraseña de prueba (mínimo 12 caracteres): ' fixture_password
  echo
  printf '%s\n%s\n' "$fixture_email" "$fixture_password" |
    node ops/scripts/test-supabase-auth-preflight.mjs --prepare-web
  unset fixture_password
fi
VITE_SUPABASE_PUBLISHABLE_KEY="$key" npm run dev:web
