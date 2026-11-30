#!/usr/bin/env bash
# Build the API image, label it with its commit, and check that a container
# made from it answers. It publishes nothing: the caller does, or does not.
#
# Usage: scripts/ci-build-image.sh <image:tag> <commit>
#
# IMAGE_CHECK_TRIES and IMAGE_CHECK_WAIT (seconds) set how long the container
# is given to answer: 15 tries, 2 seconds apart, unless they are set.
set -euo pipefail

usage="usage: scripts/ci-build-image.sh <image:tag> <commit>"
IMAGE="${1:?$usage}"
COMMIT="${2:?$usage}"
TRIES="${IMAGE_CHECK_TRIES:-15}"
WAIT="${IMAGE_CHECK_WAIT:-2}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NAME="cockpit-image-check-$$"

cd "$REPO_ROOT"

docker build --no-cache \
  --label "org.opencontainers.image.revision=$COMMIT" \
  -t "$IMAGE" packages/api

revision="$(docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$IMAGE")"
if [ "$revision" != "$COMMIT" ]; then
  echo "ci-build-image: the image's revision label is '$revision', expected '$COMMIT'" >&2
  exit 1
fi

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

# The secrets are throwaway values for this one container.
docker run -d --name "$NAME" \
  -e "JWT_SECRET=ci-test-secret-$(date +%s)" \
  -e API_KEY=ci-test-key \
  -e AUTH_MODE=key \
  "$IMAGE" >/dev/null

try=1
while [ "$try" -le "$TRIES" ]; do
  if answer="$(docker exec "$NAME" wget -qO- http://localhost:3000/ 2>&1)" &&
    printf '%s' "$answer" | grep -q '"status":"ok"'; then
    echo "ci-build-image: $IMAGE answers (try $try), revision $COMMIT"
    exit 0
  fi
  try=$((try + 1))
  sleep "$WAIT"
done

echo "ci-build-image: the container did not answer after $TRIES tries" >&2
exit 1
