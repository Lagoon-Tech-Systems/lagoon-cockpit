#!/usr/bin/env bash
# Lagoon Cockpit: deploy the image CI published for one commit of main.
#
# Usage:
#   ./scripts/deploy.sh <full commit id>   Deploy that commit's image
#   ./scripts/deploy.sh --rollback         Go back to the image that ran before
#
# The image is the one CI built, checked and published for the commit
# (ghcr.io/lagoon-tech-systems/cockpit:sha-<commit>). Nothing is built here.
# The script refuses a commit that is not on main, compose files that would
# start another image than the one asked for, and an image whose revision
# label is not the commit. When the new container does not become healthy it
# starts the previous image again.
#
# Settings (environment):
#   COCKPIT_COMPOSE_FILES  compose files, separated by ":". Default: the
#                          docker-compose.yml at the root of the repository.
#   COCKPIT_SERVICE        compose service. Default: cockpit-api
#   COCKPIT_CONTAINER      container name. Default: lagoon_cockpit_api
#   HEALTH_TRIES, HEALTH_WAIT  how long the container is given to become
#                          healthy: 30 tries, 2 seconds apart.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="ghcr.io/lagoon-tech-systems/cockpit"
BACKUP_TAG="rollback"
SERVICE="${COCKPIT_SERVICE:-cockpit-api}"
CONTAINER="${COCKPIT_CONTAINER:-lagoon_cockpit_api}"
COMPOSE_FILES="${COCKPIT_COMPOSE_FILES:-$REPO_ROOT/docker-compose.yml}"
HEALTH_TRIES="${HEALTH_TRIES:-30}"
HEALTH_WAIT="${HEALTH_WAIT:-2}"

log() { echo "[deploy] $(date -u '+%H:%M:%S') $*"; }
die() {
  echo "[deploy] ERROR: $*" >&2
  exit 1
}

usage="usage: scripts/deploy.sh <full commit id> | --rollback"
TARGET="${1:-}"
[ -n "$TARGET" ] || die "$usage"

compose_args=()
IFS=':' read -r -a compose_list <<<"$COMPOSE_FILES"
for file in "${compose_list[@]}"; do
  [ -f "$file" ] || die "compose file not found: $file"
  compose_args+=(-f "$file")
done

# The compose files must start the image they are given. A service that only
# builds, or that names an image of its own, would start something else under
# this commit's name. Compose is asked which image it would start; nothing is
# started here.
require_image() {
  local resolved
  resolved="$(COCKPIT_IMAGE="$1" docker compose "${compose_args[@]}" config --images "$SERVICE")" ||
    die "could not read the compose files for the service '$SERVICE'"
  [ "$resolved" = "$1" ] ||
    die "the compose files would start '$resolved', not '$1'. The service '$SERVICE' must take its image from COCKPIT_IMAGE, as the docker-compose.yml at the root of the repository does."
}

# Start the service on one image. Never builds.
start_image() {
  COCKPIT_IMAGE="$1" docker compose "${compose_args[@]}" up -d --no-build "$SERVICE"
}

# The container's own health check decides, so no port has to be published.
wait_healthy() {
  local try=1 state
  log "Waiting for the container to become healthy..."
  while [ "$try" -le "$HEALTH_TRIES" ]; do
    state="$(docker inspect --format '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null || true)"
    if [ "$state" = "healthy" ]; then
      log "Healthy (try $try)"
      return 0
    fi
    try=$((try + 1))
    sleep "$HEALTH_WAIT"
  done
  return 1
}

# ── Rollback ──────────────────────────────────────────────
if [ "$TARGET" = "--rollback" ]; then
  command -v docker >/dev/null || die "docker not found"
  docker image inspect "$IMAGE:$BACKUP_TAG" >/dev/null 2>&1 || die "No rollback image found. Was a deploy ever run?"
  require_image "$IMAGE:$BACKUP_TAG"
  log "Rolling back to $IMAGE:$BACKUP_TAG..."
  start_image "$IMAGE:$BACKUP_TAG"
  wait_healthy || die "Rollback failed: the container is not healthy. Manual intervention required."
  log "Rollback successful"
  exit 0
fi

# ── Deploy ────────────────────────────────────────────────
COMMIT="$TARGET"
case "$COMMIT" in
  *[!0-9a-f]* | "") die "'$COMMIT' is not a full commit id. $usage" ;;
esac
[ "${#COMMIT}" -eq 40 ] || die "'$COMMIT' is not a full commit id. $usage"

# 1. The commit must be on main, as the remote has it now.
git -C "$REPO_ROOT" fetch --quiet origin main || die "could not fetch main from origin"
git -C "$REPO_ROOT" cat-file -e "$COMMIT^{commit}" 2>/dev/null || die "commit $COMMIT is not on main"
git -C "$REPO_ROOT" merge-base --is-ancestor "$COMMIT" FETCH_HEAD || die "commit $COMMIT is not on main"

command -v docker >/dev/null || die "docker not found"
NEW_IMAGE="$IMAGE:sha-$COMMIT"
require_image "$NEW_IMAGE"

# 2. Take the published image, and check it is that commit's.
log "Pulling $NEW_IMAGE..."
docker pull "$NEW_IMAGE" || die "could not pull $NEW_IMAGE. CI publishes an image for each commit of main once its checks pass."
revision="$(docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$NEW_IMAGE")"
[ "$revision" = "$COMMIT" ] || die "the image's revision label is '$revision', expected '$COMMIT'"

# 3. Keep what runs now, so there is something to go back to.
if previous="$(docker inspect --format '{{.Image}}' "$CONTAINER" 2>/dev/null)" && [ -n "$previous" ]; then
  log "Keeping the current image as $IMAGE:$BACKUP_TAG"
  docker tag "$previous" "$IMAGE:$BACKUP_TAG"
  have_previous=yes
else
  have_previous=no
fi

record() {
  echo "deploy record: commit=$COMMIT time=$(date -u '+%Y-%m-%dT%H:%M:%SZ') health=$1 rolled_back=$2"
}

# 4. Start the new image and wait for it.
log "Starting $NEW_IMAGE..."
start_image "$NEW_IMAGE"
if wait_healthy; then
  log "Deploy successful"
  record ok no
  exit 0
fi

# 5. Not healthy: go back.
log "The new container is not healthy."
if [ "$have_previous" = yes ]; then
  log "Going back to $IMAGE:$BACKUP_TAG..."
  start_image "$IMAGE:$BACKUP_TAG"
  if wait_healthy; then
    record failed yes
    die "the deploy failed and the previous image runs again. Investigate commit $COMMIT."
  fi
fi
record failed no
die "the deploy failed and nothing healthy runs. Manual intervention required."
