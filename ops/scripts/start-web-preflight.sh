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
  if [[ ! -t 1 ]]; then
    echo 'Abre una terminal interactiva para crear una cuenta de prueba.' >&2
    exit 1
  fi
  fixture_role=${2:-inventory}
  case "$fixture_role" in
    administrator|sales|inventory|accounting) ;;
    *) echo 'Roles de prueba: administrator, sales, inventory o accounting.' >&2; exit 1 ;;
  esac
  fixture_email=$(node -e 'console.log("insignia-prueba-" + require("node:crypto").randomUUID() + "@example.com")')
  fixture_password=$(node -e 'console.log("InsigniaAa1!" + require("node:crypto").randomBytes(12).toString("hex"))')
  printf '%s\n%s\n' "$fixture_email" "$fixture_password" |
    node ops/scripts/test-supabase-auth-preflight.mjs --prepare-web "$fixture_role"
  printf 'Correo de prueba: %s\n' "$fixture_email" > /dev/tty
  printf 'Clave temporal de prueba: %s\n' "$fixture_password" > /dev/tty
  unset fixture_password
fi
VITE_SUPABASE_PUBLISHABLE_KEY="$key" npm run dev:web:auth
