#!/usr/bin/env bash
# Run on a site-approved Linux image-building host with Docker + Enroot.
set -euo pipefail
umask 077
usage() {
  echo 'Usage: scripts/slurm/build-training-image.sh NEW_OUTPUT_DIR'
  echo 'Optional: BASE_IMAGE, NODE_IMAGE, IMAGE_TAG (local Docker tag), HOST_HF_HOME (prefetch model)'
  echo 'Creates automotive-sft.sqsh, SHA256SUMS, pip-freeze.txt and build-info.txt.'
}
if [[ ${1:-} == --help || ${1:-} == -h ]]; then usage; exit 0; fi
[[ $# == 1 ]] || { usage >&2; exit 2; }
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
[[ -z $(git -C "$repo" status --porcelain --untracked-files=no) ]] || { echo 'Commit tracked changes first' >&2; exit 2; }
source_sha=$(git -C "$repo" rev-parse HEAD)
for cmd in docker enroot sha256sum realpath; do command -v "$cmd" >/dev/null || { echo "Missing $cmd" >&2; exit 2; }; done
base=${BASE_IMAGE:-nvcr.io/nvidia/pytorch:25.11-py3}
node_image=${NODE_IMAGE:-node:22-bookworm-slim}
tag=${IMAGE_TAG:-automotive-sft:${source_sha:0:12}}
out=$(realpath -m "$1")
[[ "$out/" != "$repo/"* ]] || { echo 'Output must be outside the repository' >&2; exit 2; }
mkdir -- "$out"  # fails if destination already exists; never overwrite
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
# Minimal build context: no model, dataset, .git, secrets or site paths.
cp "$repo/training/phase1.6/Dockerfile" "$tmp/Dockerfile"
cp "$repo/training/phase1.6/requirements.txt" "$tmp/requirements.txt"
docker pull "$base"
docker pull "$node_image"
base_digest=$(docker image inspect --format '{{index .RepoDigests 0}}' "$base")
node_digest=$(docker image inspect --format '{{index .RepoDigests 0}}' "$node_image")
[[ "$base_digest" =~ @sha256:[a-f0-9]{64}$ && "$node_digest" =~ @sha256:[a-f0-9]{64}$ ]] || { echo 'Image digests unavailable' >&2; exit 2; }
printf 'source_sha=%s\nbase=%s\nnode=%s\ntag=%s\n' "$source_sha" "$base_digest" "$node_digest" "$tag" > "$out/build-info.txt"
docker build --platform linux/amd64 --build-arg "BASE_IMAGE=$base_digest" --build-arg "NODE_IMAGE=$node_digest" -t "$tag" "$tmp"
image_id=$(docker image inspect --format '{{.Id}}' "$tag")
printf 'docker_image_id=%s\n' "$image_id" >> "$out/build-info.txt"
# CPU imports only: no GPU allocation or model download during image build.
docker run --rm "$image_id" python -m pip check
docker run --rm "$image_id" node --version
docker run --rm "$image_id" python -m pip freeze > "$out/pip-freeze.txt"
docker run --rm "$image_id" python -c 'import torch, transformers, trl, trackio, lm_eval; print(torch.__version__,torch.version.cuda,transformers.__version__,trl.__version__)' | tee "$out/runtime-versions.txt"
# Optional CPU model prefetch on the connected build host; cache stays outside image.
if [[ -n "${HOST_HF_HOME:-}" ]]; then
  hf=$(realpath -m "$HOST_HF_HOME")
  [[ "$hf/" != "$repo/"* && "$repo/" != "$hf/"* ]] || { echo 'HF cache must be separate from source' >&2; exit 2; }
  mkdir -p "$hf"
  docker run --rm --user "$(id -u):$(id -g)" \
    --mount "type=bind,source=$repo/scripts,target=/prefetch,readonly" \
    --mount "type=bind,source=$hf,target=/hf-cache" \
    -e HF_HOME=/hf-cache -e PYTHONDONTWRITEBYTECODE=1 \
    "$image_id" python /prefetch/prefetch_phase1_model.py fetch --hf-home /hf-cache
fi
# Use a private unique temporary local tag so the chosen Docker ID is fixed for import.
export_tag="automotive-sft-enroot:${source_sha:0:12}-$$"
docker tag "$image_id" "$export_tag"
trap 'docker image rm "$export_tag" >/dev/null 2>&1 || true; rm -rf -- "$tmp"' EXIT
enroot import --output "$out/automotive-sft.partial.sqsh" "dockerd://$export_tag"
test -s "$out/automotive-sft.partial.sqsh"
mv "$out/automotive-sft.partial.sqsh" "$out/automotive-sft.sqsh"
(cd "$out"; sha256sum automotive-sft.sqsh pip-freeze.txt build-info.txt runtime-versions.txt > SHA256SUMS)
echo "Image exported: $out/automotive-sft.sqsh"
echo 'Actual Enroot/CUDA, tokenizer and training smoke remain required.'
