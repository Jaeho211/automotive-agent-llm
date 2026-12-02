#!/bin/bash
#SBATCH --job-name=automotive-phase1
#SBATCH --nodes=1
#SBATCH --ntasks-per-node=1
#SBATCH --gpus-per-node=1
#SBATCH --cpus-per-gpu=8
#SBATCH --mem=64G
#SBATCH --time=02:00:00

# Account, partition, log paths and optional mail settings are supplied at submission.
# No training image or private cluster paths are embedded.
set -euo pipefail
umask 077
die() { echo "ERROR: $*" >&2; exit 2; }
if [[ "${1:-}" == --help ]]; then
    echo 'Usage: sbatch [site options] h200-enroot.sbatch {prepare|run|evaluate|ifeval-smoke|ifeval} [runner args]'
    echo 'Set REPO, HOST_RUNS, TRAIN_IMAGE, TRAIN_IMAGE_SHA256 and optionally HOST_HF_HOME on the submission host.'
    exit 0
fi
case "${1:-}" in prepare|run|evaluate|ifeval-smoke|ifeval) ;; *) die "Invalid stage";; esac
for arg in "$@"; do
    case "$arg" in --gpu|--gpu=*|--gpus|--gpus=*|--device|--device=*) die "GPU selection belongs to SLURM";; esac
done
: "${SLURM_JOB_ID:?SLURM allocation required}"
: "${CUDA_VISIBLE_DEVICES:?SLURM must expose the allocated GPU}"
[[ "$CUDA_VISIBLE_DEVICES" != *,* ]] || die "One GPU per job"
[[ "${SLURM_NTASKS:-1}" == 1 && "${WORLD_SIZE:-1}" == 1 ]] || die "One task per job"
: "${REPO:?Set REPO to the clean shared checkout}"
: "${HOST_RUNS:?Set HOST_RUNS to private shared run storage}"
: "${TRAIN_IMAGE:?Set TRAIN_IMAGE to an approved training .sqsh}"
: "${TRAIN_IMAGE_SHA256:?Set TRAIN_IMAGE_SHA256 to its expected digest}"
[[ "$TRAIN_IMAGE_SHA256" =~ ^[0-9a-f]{64}$ ]] || die "Invalid image digest"
[[ -f "$TRAIN_IMAGE" && "$TRAIN_IMAGE" == *.sqsh ]] || die "Missing training image"
[[ -d "$REPO" && -f "$REPO/scripts/slurm/h200-job.sh" && -f "$REPO/scripts/slurm/enroot-command.rc" ]] || die "Invalid checkout"
[[ -d "$HOST_RUNS" && -w "$HOST_RUNS" ]] || die "Create private writable shared run root first"
REPO=$(realpath "$REPO")
HOST_RUNS=$(realpath "$HOST_RUNS")
TRAIN_IMAGE=$(realpath "$TRAIN_IMAGE")
[[ "$HOST_RUNS/" != "$REPO/"* && "$REPO/" != "$HOST_RUNS/"* ]] || die "Separate checkout and private storage"
HOST_HF_HOME=${HOST_HF_HOME:-$HOST_RUNS/cache/huggingface}
[[ -d "$HOST_HF_HOME" && -r "$HOST_HF_HOME" ]] || die "Stage the approved HF cache before submitting"
HOST_HF_HOME=$(realpath "$HOST_HF_HOME")
for path in "$REPO" "$HOST_RUNS" "$HOST_HF_HOME"; do
    [[ "$path" != *:* && ! "$path" =~ [[:space:]] ]] || die "Enroot mount paths must not contain colons or whitespace"
done
[[ -z $(git -C "$REPO" status --porcelain --untracked-files=no) ]] || die "Dirty tracked source"
source_sha=$(git -C "$REPO" rev-parse HEAD)
if [[ -n "${EXPECTED_REPO_SHA:-}" ]]; then
    [[ "$source_sha" == "$EXPECTED_REPO_SHA" ]] || die "Source changed after submission"
fi
actual_sha=$(sha256sum "$TRAIN_IMAGE")
actual_sha=${actual_sha%% *}
[[ "$actual_sha" == "$TRAIN_IMAGE_SHA256" ]] || die "Image hash mismatch"
command -v enroot >/dev/null || die "Enroot not installed"
container="automotive-phase1-${SLURM_JOB_ID}-${SLURM_RESTART_COUNT:-0}-$$"
printf 'Job=%s Node=%s Source=%s ImageSHA256=%s GPU=%s Container=%s\n' \
    "$SLURM_JOB_ID" "$(hostname)" "$source_sha" "$actual_sha" "$CUDA_VISIBLE_DEVICES" "$container"
created=0
cleanup() {
    local rc=$?
    trap - EXIT
    if ((created)); then
        enroot remove -f "$container" || echo "WARNING: cleanup failed for $container" >&2
    fi
    exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Unique container: never delete an existing unrelated container.
enroot create -n "$container" "$TRAIN_IMAGE"
created=1
# Override the image command script, not NVIDIA driver/mount hooks.
# Mount the source read-only and keep artifacts/cache on shared storage.
enroot start --rw \
    --rc "$REPO/scripts/slurm/enroot-command.rc" \
    --env "SLURM_JOB_ID=$SLURM_JOB_ID" \
    --env "CUDA_VISIBLE_DEVICES=$CUDA_VISIBLE_DEVICES" \
    --env "PHASE1_IMAGE_SHA256=$actual_sha" \
    --env "EXPECTED_REPO_SHA=$source_sha" \
    --env RUN_ROOT=/runs \
    --env HF_HOME=/hf-cache \
    --env HF_HUB_CACHE=/hf-cache/hub \
    --env HUGGINGFACE_HUB_CACHE=/hf-cache/hub \
    --env HF_DATASETS_CACHE=/hf-cache/datasets \
    --env HF_HUB_OFFLINE=1 \
    --env TRANSFORMERS_OFFLINE=1 \
    --env HF_DATASETS_OFFLINE=1 \
    --env NLTK_DATA=/runs/cache/nltk \
    --env TRACKIO_DIR=/runs/trackio \
    --mount "$REPO:/workspace/automotive-agent-llm:none:bind,ro,x-create=dir" \
    --mount "$HOST_RUNS:/runs:none:bind,rw,x-create=dir" \
    --mount "$HOST_HF_HOME:/hf-cache:none:bind,rw,x-create=dir" \
    "$container" /bin/bash /workspace/automotive-agent-llm/scripts/slurm/h200-job.sh "$@"
