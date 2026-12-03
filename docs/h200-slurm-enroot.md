# SLURM + Enroot H200 execution

Owner confirmed the H200 cluster runs batch jobs with sbatch and Enroot. This is the primary execution target; the Python training/evaluation contracts do not change. The submission host orchestrates jobs; each GPU process runs inside the approved container. Do not install into the login node, submit from inside a container unless the site explicitly supports it, or change the host driver.

## Direct Enroot (primary, confirmed site pattern)

The site uses a host sbatch script with enroot create -n, enroot start --rw, and enroot remove -f; no Pyxis flags are required. Use scripts/slurm/h200-enroot.sbatch as the host launcher and scripts/slurm/h200-job.sh as the container entrypoint. Each job gets a unique container and removes it on normal exit/failure; forced SIGKILL or node failure can require manual cleanup of that job's container. The launcher explicitly overrides the image command script with enroot-command.rc to invoke the training command rather than a serving ENTRYPOINT. Verify support for --rc and mount options on the installed Enroot. Keep NVIDIA hooks intact.

The existing vLLM serving image is not a verified training environment. Select an approved PyTorch/CUDA training .sqsh including Node 22, Git, Python, Transformers, TRL, Trackio, lm-eval and the other requirements. Build/validate it through the site's approved process, capture its SHA-256, and do not pip install in individual jobs. The launcher checks the image digest each time. A shared immutable clean checkout (including .git) is mounted read-only; runs and HF cache are separate writable shared mounts. Supply site-specific account, partition, QOS, mail settings and paths locally; never commit internal infrastructure details or personal addresses.

## Configure the local environment first

Follow [H200 environment setup](h200-environment.md). Copy scripts/slurm/env.local.example.sh outside the checkout, edit the four site settings and source the private file in each SSH session. It sets paths for the image builder, submit wrapper and dashboard consistently.

## Build the training image

Follow [Docker → Enroot image build](h200-training-image.md). The checked-in Dockerfile and build-training-image.sh create the training .sqsh and provenance from an approved Docker base. Use the resulting image and digest in the existing batch launcher.

## Offline prerequisites

The current runners use Hugging Face snapshot_download with an immutable model revision, so stage the HF cache, not merely a flat model directory. In an approved connected environment download Qwen/Qwen3.5-0.8B at revision e2ef7817335642e36630277239ea21d48f4e9fb4, including safetensors, tokenizer and configs. Transfer the complete standard cache tree (including hub/models--Qwen--Qwen3.5-0.8B/blobs and snapshots/<revision>, preserving symlinks) to the approved shared storage. Populate lm-eval's IFEval dataset and NLTK resources using the same dependency versions and cache layout before offline runs. If a flat local checkpoint exists, verify its pinned revision provenance and stage it in standard HF cache layout; do not silently substitute unverified weights. The job sets HF_HUB_OFFLINE, TRANSFORMERS_OFFLINE and HF_DATASETS_OFFLINE to 1; missing resources fail instead of downloading. No credentials are needed in offline jobs. Verify actual cache reads in smoke. Trackio and NLTK use shared run paths; check installed Trackio behavior and local-only settings.

## Automated model prefetch and submission

Use scripts/prefetch_phase1_model.py (fetch/check), which imports the exact MODEL and REVISION from the baseline runner. On an approved connected host, fetch obtains the revision-specific file inventory and downloads the matching config/tokenizer/safetensors into the standard HF cache. It validates required files and indexed shards and atomically records file sizes/SHA-256 in a local receipt. Repeated fetch validates/reuses the receipt without accessing the network. A corrupt receipt/cache fails closed; investigate and repair in a new staging cache rather than overwrite it blindly. The receipt is local integrity evidence, not a signed upstream attestation.

The image builder can do the prefetch without host Python dependencies: set HOST_HF_HOME before calling build-training-image.sh; it uses the built Docker image with a writable cache mount. Otherwise use an approved Python environment with huggingface_hub on the connected host. No model/data is embedded in the image.

```bash
# On approved connected host; optional if builder already prefetched.
python3 scripts/prefetch_phase1_model.py fetch --hf-home "$HOST_HF_HOME"
# On submission host (requires ACCOUNT, PARTITION, TRAIN_IMAGE, HOST_RUNS).
bash scripts/slurm/submit-h200.sh prepare --out /runs/prepared-v1
```

The submit wrapper resolves source and image hash, creates private run/cache directories, verifies/downloads the model BEFORE sbatch, and submits only the requested stage. If the submission host is offline, stage the complete cache and receipt, set PREFETCH_OFFLINE=1, and run the same wrapper (cache check needs only Python standard library). PREFETCH_PYTHON optionally selects an approved Python executable if a download is needed. No bypass of site network restrictions. The GPU container checks the receipt again before starting and remains offline. IFEval dataset and NLTK resources still require separate staging; this model-only prefetch never downloads evaluation examples.

## Submit from the login node

Set these shell variables to real approved local values; account, partition and optional mail settings are sbatch arguments, not repository defaults. The script defaults to one GPU, 8 CPU per GPU, 64 GiB RAM and 2 hours as initial illustrative requests; override resources according to measurements and site policy.

```bash
umask 077
export REPO="$(pwd -P)"
export EXPECTED_REPO_SHA="$(git rev-parse HEAD)"
# Set/export TRAIN_IMAGE, HOST_RUNS, HOST_HF_HOME to approved shared paths.
# Set ACCOUNT and PARTITION to approved site values.
: "${TRAIN_IMAGE:?}" "${HOST_RUNS:?}" "${HOST_HF_HOME:?}" "${ACCOUNT:?}" "${PARTITION:?}"
mkdir -p "$HOST_RUNS/logs"
export TRAIN_IMAGE_SHA256="$(sha256sum "$TRAIN_IMAGE" | cut -d ' ' -f1)"
sbatch --account="$ACCOUNT" --partition="$PARTITION" \
  --output="$HOST_RUNS/logs/%x-%j.out" --error="$HOST_RUNS/logs/%x-%j.err" \
  "$REPO/scripts/slurm/h200-enroot.sbatch" prepare --out /runs/prepared-v1
```

The direct sbatch command assumes a verified model cache receipt already exists. Prefer submit-h200.sh to enforce prefetch before allocating GPU time. Use the same exported variables and immutable checkout for each job; do not change the mount locations between preparation and training. Inside the container source is /workspace/automotive-agent-llm, run root is /runs, HF_HOME is /hf-cache. The host launcher checks scheduler GPU assignment, clean source and image hash before creating the container. Actual scheduler execution and container runtime compatibility remain unverified.

## Job boundaries and approval

Prepare job exports candidate, validates real tokenizer, runs English dev baseline and synthetic training smoke, then exits. It must finish with awaiting_independent_approval. Do CPU-only independent review and holdout audit separately; do not keep a GPU allocated while waiting. An afterok dependency on prepare is **not** sufficient authorization for training. After genuine independent approval, submit another job with the same image, source SHA and mounts, using the entrypoint arguments:

```bash
# Same sbatch site/resource/log flags as above, adjusted to appropriate wall time:
# ... h200-enroot.sbatch run --prepared /runs/prepared-v1 --approval /runs/approval.json --out /runs/pilot-v1
# ... h200-enroot.sbatch ifeval-smoke --out /runs/ifeval-smoke-v1
# ... h200-enroot.sbatch ifeval --out /runs/ifeval-base-v1
# ... h200-enroot.sbatch ifeval --training-run /runs/pilot-v1/training --checkpoint CHECKPOINT --out /runs/ifeval-sft-v1
```

Replace CHECKPOINT with the actual dev-selected checkpoint. Run IFEval smoke before pilot and full comparison after checkpoint selection. The training job internally evaluates all automotive checkpoints. For evaluation recovery use evaluate with --training-run, --baseline and a fresh --out. For resume use run with --resume-from, the original preparation and unchanged YAML, fresh output. Resume only a stopped job from a verified receipt.

For LR sweep on SLURM prefer three independent one-GPU jobs with separate YAML and --out directories, using scheduler concurrency limits; no hard-coded device IDs and no nested srun from Python. Use the existing sweep plan to generate YAMLs and verify settings; the existing multi-GPU sweep runner is for an already allocated multi-GPU host and is not the default scheduler integration. First validate Trackio concurrent local writes. The scheduler may run jobs on different nodes; use shared storage, identical image and source, and review timing comparability separately.

Monitor via squeue and sacct (if accounting enabled), inspect private stdout and experiment.json. A completed scheduler job is not proof of valid training: inspect stage manifests and gate status. Keep output, image hashes, package freeze, GPU logs and approval evidence privately. No actual sbatch submission, site-specific direct Enroot runtime validation or container execution has been performed by the cloud assistant.

References: [Enroot](https://github.com/NVIDIA/enroot), [start command](https://github.com/NVIDIA/enroot/blob/main/doc/cmd/start.md).

## Monitor training

Use [private Trackio dashboard](h200-trackio-dashboard.md) and scripts/slurm/start-dashboard.sh on an approved CPU host sharing HOST_RUNS. Default loopback + SSH tunnel; direct LAN bind requires explicit approval. Trackio launch and VAST concurrent access remain runtime checks.
