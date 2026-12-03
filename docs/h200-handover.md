# H200 handover — Phase 1 English pilot

## Starting state (2026-12-02)

The CPU-verifiable combined revision candidate passed CI at d299528f58cbce1119d8c41b46aaf6e426bd6f91 (run 46881709733). English pilot: 828 positive, 207 no-call; 42 wording overlays (13 positive, 29 negative), 993 unchanged. The raw archive of 1,899 rows is intact; Korean 864 rows are excluded. Full same-assistant provisional review, not independent approval. No measured H200 training, baseline or IFEval scores. The newly added real-tokenizer preflight and all GPU paths still require actual host execution.

Goal: establish a reproducible single-turn non-thinking Qwen3.5-0.8B baseline and pilot SFT, with local Trackio, not production vehicle control. Keep Phase 2+, main-scale 4,140 examples, final test and deployment locked. See [training protocol](../training/phase1.6/README.md) and [OMP goal](h200-omp-goal.md).

## A. Host and environment

First follow [local environment setup](h200-environment.md) and source the private environment file. Keep real site settings outside the public repository.

**Primary target: SLURM sbatch + direct Enroot create/start/remove.** Use scripts/slurm/h200-enroot.sbatch with an approved training image and offline cache. Follow [SLURM/Enroot execution](h200-slurm-enroot.md) for image preparation, mounts and batch commands. The shell commands in sections B–D are container-side reference commands, not login-node execution. The standalone venv example below is a fallback only if the site explicitly authorizes it; for Enroot use the same pinned image/overlay and in-container paths across all jobs.

Use an allocated H200, not someone else's GPU. On SLURM request a GPU through the approved local partition/account and run inside the allocation. Do not hard-code a partition or overwrite scheduler CUDA_VISIBLE_DEVICES. On an exclusively allocated two-GPU workstation, use indices 0/1 only after checking allocation. Keep artifacts in an approved private storage area outside the clone. Provision space for multiple full model/optimizer checkpoints and resume copies. No secrets, company logs, private holdout or weights in public Git.

```bash
git clone https://github.com/Jaeho211/automotive-agent-llm.git
cd automotive-agent-llm
git switch main
git pull --ff-only
git status --short
git rev-parse HEAD
nvidia-smi
node --version     # CI uses Node 22
python3 --version
```

Use an isolated Python environment outside the repo. Choose Python and the PyTorch CUDA wheel compatible with the approved host driver and package mirror; no host driver changes. Install PyTorch first using the company's supported method, then the project requirements. The requirements are a compatibility candidate, not a validated lock (Transformers pinned; remaining packages not yet pinned). Do not silently upgrade dependencies after preparation. Verify installed versions, pip check, CUDA availability and BF16 on one visible allocated GPU. Prepare pinned Hugging Face model snapshot and IFEval task/resources through authorized network/cache; never bypass restrictions. If access is blocked, report the exact missing package, dataset or revision. The model revision is in pilot.yaml; do not substitute another model silently.

```bash
umask 077
export RUN_ROOT="$HOME/automotive-runs"
mkdir -p "$RUN_ROOT"
python3 -m venv "$RUN_ROOT/venv"
source "$RUN_ROOT/venv/bin/activate"
# Install the approved CUDA PyTorch build first.
python -m pip install -r training/phase1.6/requirements.txt
python -m pip check
python -c 'import torch; print(torch.__version__,torch.version.cuda,torch.cuda.is_available(),torch.cuda.device_count(),torch.cuda.is_bf16_supported())'
```

Set an approved local Trackio directory if supported by the installed version. Verify local dashboard and no external synchronization. Never pass API keys or inherited remote tracking settings. Use the host's approved network access; expose dashboards on loopback only or via approved access controls. Capture package lock and host facts privately. Confirm HF and NLTK IFEval resources before freezing pip environment.

For the approved Docker-to-Enroot build, follow [training image guide](h200-training-image.md). Build on an approved image-building host, not the login node. Actual image build and GPU smoke are required.

## B. CPU verification and prepare

Run the exact current CI verification commands in .github/workflows/phase1-tools.yml (including dataset export, positive review and lexical screen) locally or confirm exact-SHA CI. Do not assume prior commit CI covers modified sources. Fix genuine bugs, test, commit source only; rerun preparation after any source or dependency change.

Examples below assume one already visible allocated GPU (omit --gpu). If CUDA_VISIBLE_DEVICES is not set, choose an explicitly allocated GPU with --gpu TOKEN. The IFEval script requires exactly one visible GPU.

```bash
python scripts/run_phase1_experiment.py prepare --out "$RUN_ROOT/prepared-v1"
```

Stages: candidate export -> real-tokenizer CPU preflight of all 1,035 (exact template prefix, assistant-only labels, EOS, 16K context and 256-output budget; report failures, no truncation) -> BF16 English expanded dev baseline -> one synthetic CUDA TRL training step -> pending approval template. Confirm experiment.json status awaiting_independent_approval and all child manifests. Inspect actual generation, output format, exact case count, prompt hashes, finite loss, frozen vision and trainable params, checkpoint receipt, GPU memory and actual Trackio local logging. A synthetic smoke is not a full training success. Also run IFEval smoke before starting pilot:

```bash
python scripts/run_phase1_ifeval.py run --smoke --out "$RUN_ROOT/ifeval-smoke-v1"
```

If GPU tests require source/dependency fixes, commit reviewed changes and regenerate preparation under the new SHA; never edit hashes to pass.

## C. Independent semantic gate (no GPU necessary)

```bash
python scripts/audit_phase1_pilot.py screen --candidate "$RUN_ROOT/prepared-v1/candidate" --out "$RUN_ROOT/screen-v1"
python scripts/audit_phase1_pilot.py prepare --candidate "$RUN_ROOT/prepared-v1/candidate" --out "$RUN_ROOT/blind-v1"
```

Use a separate approved independent model/reviewer, not the original generator. Provide only individual review-input.jsonl records plus the instruction section in training/phase1.5/quality/independent-review.md. Give no repo browsing, gold, key, other examples or final-test access. Do not pass private company data to external systems. Save raw responses; record actual model/revision, sampling, date and independence limits. Use bounded concurrency if the approved reviewer supports isolated calls. If no independent model/reviewer is available, stop and report. Reconcile:

```bash
python scripts/audit_phase1_pilot.py reconcile --candidate "$RUN_ROOT/prepared-v1/candidate" --review-dir "$RUN_ROOT/blind-v1" --responses "$RUN_ROOT/reviewer-responses.jsonl" --out "$RUN_ROOT/review-evidence-v1.json"
```

Independently adjudicate every row, resolve mismatches/uncertainty and lexical contrast flags, preserve legitimate minimal pairs. Establish a fresh isolated private final holdout with semantic-family disjointness and exact/near-duplicate review; only the authorized holdout owner accesses it. Existing public pilot/dev is not a final holdout. No automated claim that lexical screening proves no leakage. Record a genuine audit file hash and reviewer evidence. Review baseline failure modes. Only the authorized adjudicator can complete a separate approval.json from the pending template; no mass auto-accept. If any row changes, revalidate/review and regenerate preparation. Stop if any gate remains unresolved. An approval is an attestation, not an authenticated proof.

## D. Approved pilot and evaluation

```bash
python scripts/run_phase1_experiment.py run --prepared "$RUN_ROOT/prepared-v1" --approval "$RUN_ROOT/approval.json" --out "$RUN_ROOT/pilot-v1"
```

Default LR 2e-5, 3 epochs, effective batch 16, BF16 autocast and FP32 stored params, full text path and frozen vision, no packing. Check loss/grad norm, step time, memory, checkpoints, actual samples and dev paired improvements/regressions. Review provisional dev ranking (macro positive exact, no-call recall, overall exact, format validity), seen vs dev-unseen, group denominators; no automatic acceptance. Fix bugs rather than weaken gates. If first pilot is valid and owner approves additional compute, run bounded LR sweep (1e-5/2e-5/5e-5); see protocol for two allocated GPU tokens. Verify Trackio multi-process behavior before parallel use; do not launch overlapping sweeps. Resume uses verified local receipts only, with same source, config, environment and approved data.

Run full IFEval baseline and selected checkpoint after dev selection is locked. Replace CHECKPOINT with the actual ranked choice:

```bash
python scripts/run_phase1_ifeval.py run --out "$RUN_ROOT/ifeval-base-v1"
python scripts/run_phase1_ifeval.py run --training-run "$RUN_ROOT/pilot-v1/training" --checkpoint CHECKPOINT --out "$RUN_ROOT/ifeval-sft-v1"
python scripts/run_phase1_ifeval.py compare --baseline "$RUN_ROOT/ifeval-base-v1" --candidate "$RUN_ROOT/ifeval-sft-v1" --out "$RUN_ROOT/ifeval-comparison-v1.json" --trackio
```

Report all four official metrics and strict mean delta; no threshold was approved. Do not choose epoch using IFEval, final test or test loss. No main generation, general-mix training, GGUF/Hexagon deployment or multi-turn expansion until pilot review and owner decision.

## E. Report / stop

Return source SHA, CI run, host GPU/driver/torch/environment identifiers, token preflight lengths/coverage, baseline scores and denominators, independent review evidence counts and unresolved IDs, holdout audit status (no private content), smoke result, pilot metrics if authorized, selected checkpoint provenance, IFEval deltas, resource/time statistics actually measured, limitations and next decision. Preserve private artifacts. Public commits may contain code, synthetic tests and sanitized aggregate reports only after verifying publication policy. If stopped, identify exact gate, logs and minimal next action. Never label an unrun test PASS.

## F. Live training dashboard

See [Trackio dashboard guide](h200-trackio-dashboard.md). Start scripts/slurm/start-dashboard.sh on an approved CPU host; reuse the training image with --enroot if necessary. Verify live synthetic smoke metrics through an SSH tunnel before starting the approved pilot.
