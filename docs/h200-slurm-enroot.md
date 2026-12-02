# SLURM + Enroot H200 execution

Owner confirmed the H200 cluster runs batch jobs with sbatch and Enroot. This is the primary execution target; the Python training/evaluation contracts do not change. The submission host orchestrates jobs; each GPU process runs inside the approved container. Do not install into the login node, submit from inside a container unless the site explicitly supports it, or change the host driver.

## Site-specific inputs (must be confirmed on the cluster)

- Existing submission wrapper or Pyxis SPANK support (check sbatch --help for --container-image; Enroot alone does not imply Pyxis).
- Approved H200 partition/account/QOS, GPU request syntax and time/memory limits.
- Approved PyTorch/CUDA Enroot image (prefer immutable .sqsh, capture its SHA-256 or approved immutable digest); Node 22, Git, Python, requirements and IFEval dependencies included in the image or an approved pinned overlay at a fixed path. Validate the actual driver/torch pair; no speculative image version.
- Shared private storage for artifacts, caches, Trackio, checkpoint and SLURM logs; same absolute in-container paths in every job. No runtime installs that change pip freeze between stages. Build/test a new image if dependencies change; rerun prepare under the new environment.

## Pyxis example (only if supported)

Run on submission host. Set REPO to the immutable clean checkout, HOST_RUNS to an approved private shared directory, IMAGE to an approved .sqsh file, PARTITION to the actual H200 partition. No site identifiers are committed. Capture git SHA and image SHA-256 in a private run record. The resource values below are illustrative initial requests (not measured or cluster-approved); adapt them to site policy. Add account/QOS as required; use site-specific GRES syntax if needed.

```bash
umask 077
REPO="$(pwd -P)"
# Set HOST_RUNS, IMAGE, PARTITION to real cluster values before continuing.
: "${HOST_RUNS:?}" "${IMAGE:?}" "${PARTITION:?}"
mkdir -p "$HOST_RUNS/logs"
git -C "$REPO" rev-parse HEAD
sha256sum "$IMAGE"
sbatch --partition="$PARTITION" --nodes=1 --ntasks=1 --gres=gpu:1 \
  --cpus-per-task=8 --mem=64G --time=02:00:00 \
  --job-name=auto-prepare --output="$HOST_RUNS/logs/%x-%j.out" \
  --container-image="$IMAGE" \
  --container-mounts="$REPO:/workspace/automotive-agent-llm:ro,$HOST_RUNS:/runs" \
  --container-workdir=/workspace/automotive-agent-llm \
  "$REPO/scripts/slurm/h200-job.sh" prepare --out /runs/prepared-v1
```

If the site runs a host sbatch script that calls srun --container-image or enroot start directly, keep that existing launcher. Bind the same source and run directories and invoke bash /workspace/automotive-agent-llm/scripts/slurm/h200-job.sh with the same stage/arguments **inside** the container, not on the login node. Do not nest containers. The entrypoint requires SLURM_JOB_ID, exactly one scheduler-assigned CUDA_VISIBLE_DEVICES token, one CUDA GPU visible to torch and BF16 support. If the site exposes GPU visibility differently, resolve it using the approved site launcher; do not guess physical indices or hard-code CUDA_VISIBLE_DEVICES=0.

## Job boundaries and approval

Prepare job exports candidate, validates real tokenizer, runs English dev baseline and synthetic training smoke, then exits. It must finish with awaiting_independent_approval. Do CPU-only independent review and holdout audit separately; do not keep a GPU allocated while waiting. An afterok dependency on prepare is **not** sufficient authorization for training. After genuine independent approval, submit another job with the same image, source SHA and mounts, using the entrypoint arguments:

```bash
# Same sbatch resource / container flags as above, adjusted to appropriate wall time:
# ... h200-job.sh run --prepared /runs/prepared-v1 --approval /runs/approval.json --out /runs/pilot-v1
# ... h200-job.sh ifeval-smoke --out /runs/ifeval-smoke-v1
# ... h200-job.sh ifeval --out /runs/ifeval-base-v1
# ... h200-job.sh ifeval --training-run /runs/pilot-v1/training --checkpoint CHECKPOINT --out /runs/ifeval-sft-v1
```

Replace CHECKPOINT with the actual dev-selected checkpoint. Run IFEval smoke before pilot and full comparison after checkpoint selection. The training job internally evaluates all automotive checkpoints. For evaluation recovery use evaluate with --training-run, --baseline and a fresh --out. For resume use run with --resume-from, the original preparation and unchanged YAML, fresh output. Resume only a stopped job from a verified receipt.

For LR sweep on SLURM prefer three independent one-GPU jobs with separate YAML and --out directories, using scheduler concurrency limits; no hard-coded device IDs and no nested srun from Python. Use the existing sweep plan to generate YAMLs and verify settings; the existing multi-GPU sweep runner is for an already allocated multi-GPU host and is not the default scheduler integration. First validate Trackio concurrent local writes. The scheduler may run jobs on different nodes; use shared storage, identical image and source, and review timing comparability separately.

Monitor via squeue and sacct (if accounting enabled), inspect private stdout and experiment.json. A completed scheduler job is not proof of valid training: inspect stage manifests and gate status. Keep output, image hashes, package freeze, GPU logs and approval evidence privately. No actual sbatch submission, site-specific Pyxis validation or container execution has been performed by the cloud assistant.

References: [NVIDIA Pyxis](https://github.com/NVIDIA/pyxis), [Enroot](https://github.com/NVIDIA/enroot).
