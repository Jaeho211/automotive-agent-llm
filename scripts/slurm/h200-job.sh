#!/usr/bin/env bash
# Container-side batch entrypoint. Submit using the site's existing SLURM/Enroot launcher.
# Direct Enroot launcher: scripts/slurm/h200-enroot.sbatch.
set -euo pipefail
umask 077

usage() {
  printf '%s\n' 'Usage: h200-job.sh {prepare|run|evaluate|ifeval-smoke|ifeval} [runner arguments]' \
    'Execute inside an allocated SLURM job and the approved Enroot image.' \
    'One visible GPU per job; use an explicit private --out path. Do not pass --gpu.'
}
if [[ ${1:-} == --help || ${1:-} == -h ]]; then usage; exit 0; fi
stage=${1:-}
case "$stage" in
  prepare|run|evaluate|ifeval-smoke|ifeval) shift ;;
  *) usage >&2; exit 2 ;;
esac
for arg in "$@"; do
  case "$arg" in --gpu|--gpu=*|--gpus|--gpus=*|--device|--device=*)
    echo 'GPU selection is owned by SLURM; do not override it.' >&2; exit 2 ;;
  esac
done
: "${SLURM_JOB_ID:?Run within a SLURM allocation}"
: "${CUDA_VISIBLE_DEVICES:?Site launcher must provide the allocated CUDA device}"
[[ "$CUDA_VISIBLE_DEVICES" != *,* ]] || { echo 'Exactly one CUDA device must be visible' >&2; exit 2; }
[[ ${WORLD_SIZE:-1} == 1 ]] || { echo 'Single-process jobs only' >&2; exit 2; }
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
cd "$repo"
: "${RUN_ROOT:=/runs}"
[[ -d "$RUN_ROOT" && -w "$RUN_ROOT" ]] || { echo 'Mount writable private RUN_ROOT' >&2; exit 2; }
export RUN_ROOT
export PYTHONDONTWRITEBYTECODE=1
export HF_HOME="${HF_HOME:-$RUN_ROOT/cache/huggingface}"
export NLTK_DATA="${NLTK_DATA:-$RUN_ROOT/cache/nltk}"
export TRACKIO_DIR="${TRACKIO_DIR:-$RUN_ROOT/trackio}"
mkdir -p "$HF_HOME" "$NLTK_DATA" "$TRACKIO_DIR"
[[ -z $(git status --porcelain --untracked-files=no) ]] || { echo 'Dirty tracked source' >&2; exit 2; }
source_sha=$(git rev-parse HEAD)
if [[ -n "${EXPECTED_REPO_SHA:-}" && "$source_sha" != "$EXPECTED_REPO_SHA" ]]; then
  echo 'Mounted checkout differs from submission SHA' >&2; exit 2
fi
printf 'SLURM_JOB_ID=%s stage=%s repo=%s image=%s\n' "$SLURM_JOB_ID" "$stage" "$source_sha" "${PHASE1_IMAGE_SHA256:-not-recorded}"
python scripts/prefetch_phase1_model.py check --hf-home "$HF_HOME"
python -m pip check
python - <<'PY'
import torch
assert torch.cuda.is_available() and torch.cuda.device_count() == 1
assert torch.cuda.is_bf16_supported()
print("torch:", torch.__version__, "CUDA:", torch.version.cuda, "GPU:", torch.cuda.get_device_name(0))
PY
case "$stage" in
  prepare|run|evaluate)
    exec python scripts/run_phase1_experiment.py "$stage" "$@" ;;
  ifeval-smoke)
    exec python scripts/run_phase1_ifeval.py run --smoke "$@" ;;
  ifeval)
    exec python scripts/run_phase1_ifeval.py run "$@" ;;
esac
