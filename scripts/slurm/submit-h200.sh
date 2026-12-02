#!/usr/bin/env bash
# Approved submission host. Fetch only if cache receipt absent; no network in GPU jobs.
set -euo pipefail
umask 077
if [[ ${1:-} == --help || ${1:-} == -h ]]; then
  echo 'Usage: submit-h200.sh {prepare|run|evaluate|ifeval-smoke|ifeval} [runner args]'
  echo 'Set ACCOUNT, PARTITION, TRAIN_IMAGE, HOST_RUNS; optional HOST_HF_HOME, PREFETCH_PYTHON, PREFETCH_OFFLINE=1, TRAIN_IMAGE_SHA256.'
  echo 'PREFETCH_PYTHON must have huggingface_hub only if downloading on this host.'
  exit 0
fi
case "${1:-}" in prepare|run|evaluate|ifeval-smoke|ifeval) ;; *) echo 'Invalid stage' >&2; exit 2;; esac
for arg in "$@"; do
  case "$arg" in --gpu|--gpu=*|--gpus|--gpus=*|--device|--device=*) echo 'GPU selection belongs to SLURM' >&2; exit 2;; esac
done
: "${ACCOUNT:?}" "${PARTITION:?}" "${TRAIN_IMAGE:?}" "${HOST_RUNS:?}"
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
[[ -z $(git -C "$repo" status --porcelain --untracked-files=no) ]] || { echo 'Dirty tracked source' >&2; exit 2; }
export REPO="$repo"
export EXPECTED_REPO_SHA="$(git -C "$REPO" rev-parse HEAD)"
TRAIN_IMAGE=$(realpath "$TRAIN_IMAGE")
[[ -f "$TRAIN_IMAGE" && "$TRAIN_IMAGE" == *.sqsh ]] || { echo 'Missing image' >&2; exit 2; }
export TRAIN_IMAGE
HOST_RUNS=$(realpath -m "$HOST_RUNS")
HOST_HF_HOME=$(realpath -m "${HOST_HF_HOME:-$HOST_RUNS/cache/huggingface}")
[[ "$HOST_RUNS/" != "$REPO/"* && "$REPO/" != "$HOST_RUNS/"* && "$HOST_HF_HOME/" != "$REPO/"* ]] || { echo 'Use separate private storage' >&2; exit 2; }
export HOST_RUNS HOST_HF_HOME
mkdir -p "$HOST_RUNS/logs" "$HOST_HF_HOME"
actual=$(sha256sum "$TRAIN_IMAGE"); actual=${actual%% *}
if [[ -n "${TRAIN_IMAGE_SHA256:-}" && "$TRAIN_IMAGE_SHA256" != "$actual" ]]; then
  echo 'Image digest mismatch' >&2; exit 2
fi
export TRAIN_IMAGE_SHA256="$actual"
mode=fetch
[[ "${PREFETCH_OFFLINE:-0}" != 1 ]] || mode=check
# Do not override existing offline settings or site network policy.
"${PREFETCH_PYTHON:-python3}" "$REPO/scripts/prefetch_phase1_model.py" "$mode" --hf-home "$HOST_HF_HOME"
# Submit only the explicitly requested stage, never chain approval automatically.
sbatch --account="$ACCOUNT" --partition="$PARTITION" \
  --output="$HOST_RUNS/logs/%x-%j.out" --error="$HOST_RUNS/logs/%x-%j.err" \
  "$REPO/scripts/slurm/h200-enroot.sbatch" "$@"
