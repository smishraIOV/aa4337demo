#!/usr/bin/env bash
# Load repo-root .env files without overriding variables already set in the shell.
#
# Usage (from another script):
#   ROOT="$(cd "$(dirname "$0")/.." && pwd)"
#   # shellcheck source=scripts/load-env.sh
#   source "$ROOT/scripts/load-env.sh"
#   load_repo_env "$ROOT"

load_repo_env() {
  local root="${1:?repo root required}"
  local file line key val

  for file in "$root/.env" "$root/.env.local"; do
    [[ -f "$file" ]] || continue
    while IFS= read -r line || [[ -n "$line" ]]; do
      [[ "$line" =~ ^[[:space:]]*# ]] && continue
      [[ "$line" =~ ^[[:space:]]*$ ]] && continue
      if [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
        key="${BASH_REMATCH[1]}"
        val="${BASH_REMATCH[2]}"
        # Trim trailing inline comments (unquoted values only).
        if [[ "$val" != \"*\" && "$val" != \'*\' ]]; then
          val="${val%%[[:space:]]#*}"
        fi
        val="${val#"${val%%[![:space:]]*}"}"
        val="${val%"${val##*[![:space:]]}"}"
        if [[ "$val" == \"*\" && "$val" == *\" ]]; then
          val="${val:1:${#val}-2}"
        elif [[ "$val" == \'*\' && "$val" == *\' ]]; then
          val="${val:1:${#val}-2}"
        fi
        if [[ -z "${!key+x}" ]]; then
          export "${key}=${val}"
        fi
      fi
    done < "$file"
  done
}
