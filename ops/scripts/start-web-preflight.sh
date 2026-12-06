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
  while true; do
    read -r -p 'Correo sintético [insignia-prueba@example.com]: ' fixture_email
    fixture_email=${fixture_email:-insignia-prueba@example.com}
    if [[ "$fixture_email" =~ ^insignia-[a-z0-9-]+@example[.]com$ ]]; then
      break
    fi
    echo 'Usa un correo sintético como insignia-prueba@example.com.'
  done
  while true; do
    read -rs -p 'Contraseña de prueba (mínimo 12 caracteres): ' fixture_password
    echo
    if (( ${#fixture_password} >= 12 )); then
      break
    fi
    echo 'La contraseña debe tener al menos 12 caracteres.'
  done
  printf '%s\n%s\n' "$fixture_email" "$fixture_password" |
    node ops/scripts/test-supabase-auth-preflight.mjs --prepare-web
  unset fixture_password
fi
VITE_SUPABASE_PUBLISHABLE_KEY="$key" npm run dev:web
