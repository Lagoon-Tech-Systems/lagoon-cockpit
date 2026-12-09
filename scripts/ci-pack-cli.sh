#!/usr/bin/env bash
# Pack the CLI as npm would publish it, install the tarball in an empty
# folder, and run the installed command. It publishes nothing.
#
# Usage: scripts/ci-pack-cli.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cd "$REPO_ROOT/packages/cli"
tarball="$(npm pack --silent --pack-destination "$work")"

cd "$work"
npm init -y >/dev/null
npm install --no-audit --no-fund --ignore-scripts "./$tarball" >/dev/null

if ! ./node_modules/.bin/cockpit help >/dev/null; then
  echo "ci-pack-cli: the installed command 'cockpit help' failed" >&2
  exit 1
fi
echo "ci-pack-cli: $tarball installs and runs"
