#!/usr/bin/env bash
# Foreground CPU dashboard; run only on an approved dashboard/login/CPU host.
set -euo pipefail
umask 077
usage() {
  echo 'Usage: start-dashboard.sh [--enroot|--local] [--host IPv4] [--port PORT] [--allow-remote]'
  echo 'Set HOST_RUNS. Enroot mode also requires TRAIN_IMAGE and TRAIN_IMAGE_SHA256.'
  echo 'Default: local Python, 127.0.0.1:7860. Non-loopback requires --allow-remote.'
}
if [[ ${1:-} == --help || ${1:-} == -h ]]; then usage; exit 0; fi
mode=local
case "${1:-}" in --enroot) mode=enroot;shift;; --local) shift;; esac
: "${HOST_RUNS:?Set HOST_RUNS to existing private shared run directory}"
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
HOST_RUNS=$(realpath "$HOST_RUNS")
[[ -d "$HOST_RUNS/trackio" ]] || { echo 'Trackio directory missing; start/prepare training first or create private directory' >&2; exit 2; }
# Refuse remote tracking settings rather than silently redirect metrics.
while IFS= read -r key; do
  if [[ "$key" != TRACKIO_DIR && -n "${!key:-}" ]]; then
    echo "Remove inherited setting: $key" >&2; exit 2
  fi
done < <(compgen -e | grep '^TRACKIO_' || true)
export CUDA_VISIBLE_DEVICES=
export NVIDIA_VISIBLE_DEVICES=void
export HF_HUB_OFFLINE=1
export PYTHONDONTWRITEBYTECODE=1
if [[ "$mode" == local ]]; then
  export TRACKIO_DIR="$HOST_RUNS/trackio"
  exec "${DASHBOARD_PYTHON:-python3}" "$repo/scripts/show_phase1_dashboard.py" "$@"
fi
: "${TRAIN_IMAGE:?Set approved training .sqsh}"
: "${TRAIN_IMAGE_SHA256:?Set expected training image digest}"
[[ -f "$TRAIN_IMAGE" && "$TRAIN_IMAGE" == *.sqsh && "$TRAIN_IMAGE_SHA256" =~ ^[0-9a-f]{64}$ ]] || { echo 'Invalid training image/digest' >&2; exit 2; }
actual=$(sha256sum "$TRAIN_IMAGE");actual=${actual%% *}
[[ "$actual" == "$TRAIN_IMAGE_SHA256" ]] || { echo 'Image digest mismatch' >&2; exit 2; }
for path in "$repo" "$HOST_RUNS"; do
  [[ "$path" != *:* && ! "$path" =~ [[:space:]] ]] || { echo 'Unsupported Enroot mount path' >&2; exit 2; }
done
command -v enroot >/dev/null
container="automotive-trackio-$(id -u)-$$-${RANDOM}"
created=0
cleanup() {
  local rc=$?
  trap - EXIT
  if ((created)); then enroot remove -f "$container" || echo "WARNING: cleanup failed for $container" >&2; fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
enroot create -n "$container" "$TRAIN_IMAGE"
created=1
enroot start --rw --rc "$repo/scripts/slurm/enroot-command.rc" \
  --env CUDA_VISIBLE_DEVICES= --env NVIDIA_VISIBLE_DEVICES=void \
  --env HF_HUB_OFFLINE=1 --env PYTHONDONTWRITEBYTECODE=1 \
  --env TRACKIO_DIR=/trackio \
  --mount "$repo/scripts:/dashboard:none:bind,ro,x-create=dir" \
  --mount "$HOST_RUNS/trackio:/trackio:none:bind,rw,x-create=dir" \
  "$container" python /dashboard/show_phase1_dashboard.py "$@"
