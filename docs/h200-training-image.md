# Training Docker image -> Enroot

Use an approved Linux image-build host with Docker daemon access, registry access (NGC and Docker Hub or approved mirrors), sufficient storage, and Enroot installed. Do not install Docker or change drivers on the SLURM login/compute host. This recipe builds a CPU-import-checked training image, not a verified H200 runtime. No model, dataset, company credentials, source tree or private artifacts are copied into the image.

Before starting, [configure and source the private environment file](h200-environment.md). It exports IMAGE_OUTPUT_DIR and HOST_HF_HOME so the build and model prefetch use the intended shared directories. Re-source after build to load the recorded image checksum.

## Default base

The initial candidate is nvcr.io/nvidia/pytorch:25.11-py3 (CUDA 13.0.2, NVIDIA PyTorch 2.10 development build). Check the actual H200 driver against [NVIDIA release notes](https://docs.nvidia.com/deeplearning/frameworks/pytorch-release-notes/rel-25-11.html) before choosing this base; a compatible approved older/newer base can be set via BASE_IMAGE. Node 22 is copied from node:22-bookworm-slim (no npm needed); Git is used from the base or installed if missing. The Dockerfile preserves NVIDIA pip constraints and pins the existing torch-family versions during pip installation. If resolution fails, diagnose the conflict and choose a compatible base/dependency lock; do not blindly remove NVIDIA constraints or replace CUDA PyTorch. The existing requirements are a candidate, not yet a tested lock.

## One-command build and export

From a clean checkout on the approved build host:

```bash
git switch main
git pull --ff-only
# Set a NEW directory under approved shared/private storage (parent must exist).
bash scripts/slurm/build-training-image.sh "$IMAGE_OUTPUT_DIR"
```

Optional overrides: BASE_IMAGE (compatible PyTorch image), NODE_IMAGE (Node 22 amd64 image), IMAGE_TAG. The script pulls both Docker bases, records/resolves their immutable registry digests, builds from a minimal temporary context, checks Python packages/imports and Node, records the Docker image ID and pip freeze, then imports that image with Enroot dockerd://. It never submits a GPU job or overwrites an output directory. On failure, preserve diagnostics and use a new directory after fixing the cause. The resulting directory contains automotive-sft.sqsh, SHA256SUMS, build-info.txt, pip-freeze.txt and runtime-versions.txt. Verify checksums before transfer/use.

## Optional model prefetch during image build

Set HOST_HF_HOME to an approved shared cache directory before invoking the build script. It runs the model prefetch in the freshly built Docker image before Enroot conversion, without needing host Python packages. The cache is outside the image and must be transferred with its full tree, symlinks and receipt if the build host differs from the SLURM host.

```bash
export HOST_HF_HOME=/path/to/private/hf-cache
bash scripts/slurm/build-training-image.sh "$IMAGE_OUTPUT_DIR"
```

Without HOST_HF_HOME the image build does not fetch weights. Use the submission wrapper or the standalone prefetch script instead. IFEval/NLTK remain separate offline prerequisites.

## Manual equivalent

From the repo root, use a minimal isolated build context. The following tag-based commands are convenient for debugging; prefer the script for digest provenance.

```bash
docker pull nvcr.io/nvidia/pytorch:25.11-py3
docker pull node:22-bookworm-slim
docker build -t automotive-sft:v1 -f training/phase1.6/Dockerfile training/phase1.6
docker run --rm automotive-sft:v1 python -m pip check
docker run --rm automotive-sft:v1 node --version
enroot import --output automotive-sft-v1.sqsh dockerd://automotive-sft:v1
sha256sum automotive-sft-v1.sqsh
```

If Docker and Enroot are on different approved Linux hosts, use docker save -o automotive-sft-v1.tar automotive-sft:v1, approved transfer, then docker load -i automotive-sft-v1.tar and enroot import on a host that has both Docker daemon access and Enroot. Alternatively transfer the finished .sqsh to shared storage. Never transfer credentials, private data or unapproved images.

## SLURM handoff

Use the exported image path on shared storage, stage the pinned HF model cache and IFEval/NLTK resources separately, then follow [SLURM guide](h200-slurm-enroot.md).

```bash
export TRAIN_IMAGE="$IMAGE_OUTPUT_DIR/automotive-sft.sqsh"
export TRAIN_IMAGE_SHA256="$(sha256sum "$TRAIN_IMAGE" | cut -d ' ' -f1)"
# Configure REPO, EXPECTED_REPO_SHA, HOST_RUNS, HOST_HF_HOME, ACCOUNT, PARTITION per SLURM guide.
sbatch --account="$ACCOUNT" --partition="$PARTITION" \
  --output="$HOST_RUNS/logs/%x-%j.out" --error="$HOST_RUNS/logs/%x-%j.err" \
  scripts/slurm/h200-enroot.sbatch prepare --out /runs/prepared-v1
```

Verify the actual image with H200 GPU BF16 smoke, tokenizer, TRL training, Trackio and IFEval smoke. Reuse the same image digest and dependency freeze for all subsequent jobs. A full Docker build, Enroot export and actual CUDA runtime are not performed by repository CPU CI; shell syntax/help tests are not evidence of compatibility.
