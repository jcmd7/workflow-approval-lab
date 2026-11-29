#!/usr/bin/env bash
# Local-only scan. No source or candidate credentials are uploaded.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
version=8.30.1
archive_sha=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
scan_tmp=$(mktemp -d)
trap 'rm -rf "$scan_tmp"' EXIT
if command -v gitleaks >/dev/null 2>&1; then
  scanner=$(command -v gitleaks)
  if [[ "$("$scanner" version)" != "$version" ]]; then
    echo "Install Gitleaks $version, or remove the other version from PATH." >&2
    exit 2
  fi
else
  if [[ "$(uname -s)-$(uname -m)" != Linux-x86_64 ]]; then
    echo "Install Gitleaks $version for your platform, then rerun this script." >&2
    exit 2
  fi
  archive="$scan_tmp/gitleaks.tar.gz"
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    "https://github.com/gitleaks/gitleaks/releases/download/v${version}/gitleaks_${version}_linux_x64.tar.gz" \
    --output "$archive"
  printf '%s  %s\n' "$archive_sha" "$archive" | sha256sum --check --status
  tar -xzf "$archive" -C "$scan_tmp" gitleaks
  scanner="$scan_tmp/gitleaks"
fi
# Checkout must include full history (CI uses fetch-depth: 0).
"$scanner" git . --log-opts='--all --full-history' --redact --ignore-gitleaks-allow --no-banner
# Also inspect the complete committed file tree, including unchanged files.
mkdir "$scan_tmp/tree"
git archive HEAD | tar -xf - -C "$scan_tmp/tree"
"$scanner" dir "$scan_tmp/tree" --redact --ignore-gitleaks-allow --no-banner
