# H200 local environment setup

Configure the site-specific values once on a permitted build/submission/dashboard host. Keep the real configuration outside this public checkout. Do not commit internal paths, accounts, mail addresses or credentials. The same private configuration can be used in each SSH terminal if all hosts see the same shared filesystem.

## 1. Create the private environment file

From the repository root:

```bash
umask 077
LOCAL_ENV="$(dirname "$(pwd -P)")/automotive-agent.env.sh"
# Do not overwrite an existing configuration.
cp -n scripts/slurm/env.local.example.sh "$LOCAL_ENV"
chmod 600 "$LOCAL_ENV"
```

Edit the four settings at the top of that file: REPO (actual absolute clone path), IMAGE_OUTPUT_DIR (new directory for the training image; parent must exist), ACCOUNT (approved SLURM account), PARTITION (approved GPU partition). Adjust HOST_RUNS and HOST_HF_HOME only if the default sibling layout is unsuitable. Do not use the placeholder paths literally. The default layout is:

```text
shared-data/
  automotive-agent-llm/        # Git checkout
  automotive-agent.env.sh     # private, not committed
  automotive-agent-runs/      # metrics, logs, checkpoints, NLTK cache
  automotive-agent-hf-cache/  # standard HF hub and datasets cache
shared-enroot/
  automotive-sft-v1/
    automotive-sft.sqsh
    SHA256SUMS
    build-info.txt
    pip-freeze.txt
    runtime-versions.txt
```

## 2. Load in every new SSH shell

```bash
source /absolute/path/to/shared-data/automotive-agent.env.sh
cd "$REPO"
mkdir -p "$HOST_RUNS/logs" "$HOST_RUNS/trackio" "$HOST_HF_HOME"
```

Use the actual local file path. The file intentionally works before the image exists. It derives TRAIN_IMAGE and reads the expected SHA-256 from the image builder's SHA256SUMS after creation. If an existing image lacks a valid checksum, stop and investigate rather than trusting a newly computed digest. Source again after building; the submit/dashboard launchers independently verify the actual image. For a previously validated image in another directory, keep its original build record and update IMAGE_OUTPUT_DIR in the private file. No automatic global shell startup modification.

| Variable | Meaning |
|---|---|
| REPO | absolute clean checkout; submit wrapper derives it from its own location |
| IMAGE_OUTPUT_DIR | immutable image build output directory |
| TRAIN_IMAGE | IMAGE_OUTPUT_DIR/automotive-sft.sqsh |
| TRAIN_IMAGE_SHA256 | expected digest from SHA256SUMS, available after build |
| HOST_RUNS | private shared artifacts; mounted at /runs |
| HOST_HF_HOME | private HF cache; mounted at /hf-cache |
| ACCOUNT / PARTITION | SLURM submission options |
| PREFETCH_OFFLINE | 1 for pre-staged cache (default); 0 permits model download on an approved connected submission host |
| PREFETCH_PYTHON | optional approved interpreter for prefetch |
| DASHBOARD_PYTHON | optional local Trackio interpreter; unnecessary with --enroot |

The wrapper sets EXPECTED_REPO_SHA automatically when submitting. Do not set CUDA_VISIBLE_DEVICES on the login node to select a GPU; SLURM owns allocation. The batch container sets internal HF_HOME, HF_HUB_CACHE, NLTK_DATA and TRACKIO_DIR, so do not override those manually.

## 3. Build image and prefetch model once

On the approved Docker/Enroot image build host with the same checkout and shared paths, source the file and execute:

```bash
bash scripts/slurm/build-training-image.sh "$IMAGE_OUTPUT_DIR"
# Re-source the same local environment file after build.
source /absolute/path/to/shared-data/automotive-agent.env.sh
(cd "$IMAGE_OUTPUT_DIR" && sha256sum -c SHA256SUMS)
```

HOST_HF_HOME is already exported, so the image builder also downloads the exact pinned model and writes a cache receipt. The image output directory must not already exist. If build and submission hosts differ, transfer image/provenance and the complete HF cache through approved means. IFEval and NLTK resource staging is separate. See [image build guide](h200-training-image.md).

## 4. Submit and monitor

After sourcing on the submission host:

```bash
bash scripts/slurm/submit-h200.sh prepare --out /runs/prepared-v1
squeue -u "$USER"
```

Inspect the prepare journal and logs. Do not submit the pilot until independent review, holdout and baseline approval gates are met. Use a fresh output directory on retries. The full workflow is in [SLURM guide](h200-slurm-enroot.md).

On an approved dashboard host, source the same environment and use:

```bash
bash scripts/slurm/start-dashboard.sh --enroot
```

From your workstation, forward the port using SSH as described in the [Trackio guide](h200-trackio-dashboard.md). For direct LAN access only if permitted, add --host 0.0.0.0 --port 7860 --allow-remote. The browser destination is the dashboard host IP, not 0.0.0.0.

This is a configuration template, not a verified cluster deployment. Check the actual shared paths, image build, access policy, GPU allocation and VAST runtime behavior on site.
