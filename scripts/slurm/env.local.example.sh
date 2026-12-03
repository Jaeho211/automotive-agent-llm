# Copy OUTSIDE the public checkout and edit these four settings once.
# Source with Bash, not execute. Do not put tokens or passwords here.
export REPO="/path/to/shared/automotive-agent-llm"
export IMAGE_OUTPUT_DIR="/path/to/shared/enroot/automotive-sft-v1"
export ACCOUNT="YOUR_SLURM_ACCOUNT"
export PARTITION="YOUR_GPU_PARTITION"

# Private sibling directories; edit if your site requires another layout.
export HOST_RUNS="${REPO%/*}/automotive-agent-runs"
export HOST_HF_HOME="${REPO%/*}/automotive-agent-hf-cache"
export TRAIN_IMAGE="$IMAGE_OUTPUT_DIR/automotive-sft.sqsh"

# Default: login node checks pre-staged model without network.
# Use PREFETCH_OFFLINE=0 only on an approved connected submission host.
export PREFETCH_OFFLINE=1
# Optional: export PREFETCH_PYTHON=/path/to/approved/python
# Optional: export DASHBOARD_PYTHON=/path/to/matching/trackio/python

# Build script creates SHA256SUMS. Do not calculate a new expected digest
# from a potentially changed image. Re-source after building.
unset TRAIN_IMAGE_SHA256
if [[ -f "$TRAIN_IMAGE" ]]; then
    if [[ ! -r "$IMAGE_OUTPUT_DIR/SHA256SUMS" ]]; then
        echo "Missing image build SHA256SUMS: $IMAGE_OUTPUT_DIR" >&2
        return 1
    fi
    _auto_image_digest=$(awk '$2 == "automotive-sft.sqsh" {print $1}' "$IMAGE_OUTPUT_DIR/SHA256SUMS")
    if [[ ! "$_auto_image_digest" =~ ^[0-9a-f]{64}$ ]]; then
        unset _auto_image_digest
        echo "Invalid or duplicate image checksum in SHA256SUMS" >&2
        return 1
    fi
    export TRAIN_IMAGE_SHA256="$_auto_image_digest"
    unset _auto_image_digest
else
    echo "Training image not built yet; source again after image build." >&2
fi
