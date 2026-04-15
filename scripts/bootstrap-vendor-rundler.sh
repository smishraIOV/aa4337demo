#!/usr/bin/env bash
# Prepare vendor/rundler (git submodule) then `cargo build --release` (Rundler's Makefile uses dev by default).
# - Only **local** git config inside `vendor/rundler` (no global git config).
# - Only **relative** symlinks under `vendor/rundler/` (no global or system symlinks).
# - Does not modify your shell PATH.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUND="$ROOT/vendor/rundler"

cd "$ROOT"
git submodule update --init vendor/rundler

if [[ ! -f "$RUND/Cargo.toml" ]]; then
  echo "Submodule missing at $RUND" >&2
  exit 1
fi

cd "$RUND"

# Rundler's .gitmodules uses git@github.com for bundler-spec-tests. Some Git builds
# (notably Apple CLT) still pass the SSH URL through `git submodule--helper clone`
# and ignore `url.*.insteadOf`, so we pin HTTPS on the submodule entries in **this**
# repo's submodule config only (no global git config).
git config --local url.https://github.com/.insteadOf git@github.com:
for sm in \
  test/spec-tests/v0_6/bundler-spec-tests \
  test/spec-tests/v0_7/bundler-spec-tests \
  test/spec-tests/v0_8/bundler-spec-tests
do
  git config --local "submodule.${sm}.url" https://github.com/alchemyplatform/bundler-spec-tests.git
done

# Phase 1: direct submodules only. Nested `bundler-spec-tests` uses SSH for @rip7560; Apple Git
# does not rewrite that via url.insteadOf during `submodule--helper clone`, so we must patch URLs
# before any recursive clone touches @rip7560.
git submodule update --init

RIP_HTTPS="https://github.com/eth-infinitism/rip7560_contracts.git"
for v in v0_7 v0_8; do
  B="$RUND/test/spec-tests/$v/bundler-spec-tests"
  if [[ -e "$B/.git" ]]; then
    git -C "$B" config submodule.@rip7560.url "$RIP_HTTPS"
  fi
done

git submodule update --init --recursive

CT="$RUND/crates/contracts/contracts"
# Rundler's build runs forge from v0_6 / v0_7 roots; shared `common` imports forge-std, which lives under `common/lib`.
for v in v0_6 v0_7; do
  lib="$CT/$v/lib"
  mkdir -p "$lib"
  rm -f "$lib/forge-std"
  ln -sf ../../common/lib/forge-std "$lib/forge-std"
done

# These symlinks are not part of upstream Rundler; Git reports them as untracked and the parent repo
# then shows `vendor/rundler (untracked content)`. Record them in the submodule's local exclude file only
# (never committed; does not modify global git config). Use `git rev-parse --git-path` because submodules
# often use a gitfile (`vendor/rundler/.git` is a file, not a directory).
EXCLUDE="$(git -C "$RUND" rev-parse --git-path info/exclude)"
for line in \
  "crates/contracts/contracts/v0_6/lib/forge-std" \
  "crates/contracts/contracts/v0_7/lib/forge-std"
do
  touch "$EXCLUDE"
  if ! grep -qxF "$line" "$EXCLUDE" 2>/dev/null; then
    echo "$line" >> "$EXCLUDE"
  fi
done

if [[ -z "${PROTOC:-}" ]] && ! command -v protoc >/dev/null 2>&1; then
  echo "Building Rundler needs the Protocol Buffers compiler (\`protoc\`)." >&2
  echo "Install it (e.g. macOS: \`brew install protobuf\`) or set \`PROTOC\` to the full path" >&2
  echo "to the binary for this run only—no global PATH change required." >&2
  exit 1
fi

echo "Building Rundler (this can take several minutes)…"
# Upstream \`make build\` uses the dev profile; we use \`--release\` so the binary matches
# \`scripts/run-rundler.sh\` (\`target/release/rundler\`).
cargo build --release --all --all-features

BIN_REL="vendor/rundler/target/release/rundler"
SCRIPT_REL="./scripts/run-rundler.sh"
echo "Binary: $BIN_REL  (paths below are from the repository root)"
echo "Run bundler without changing PATH, e.g.:"
echo "  RUNDLER=$BIN_REL $SCRIPT_REL"
echo "Or rely on $SCRIPT_REL defaulting to that path when RUNDLER is unset and the file exists."
