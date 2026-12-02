# Phase 1.6 preparation — training platform

Owner-approved direction, 2026-12-02: TRL + Transformers + PyTorch/Accelerate + HF Datasets; Trackio local-only. Qwen3.5-0.8B, full text-path SFT with frozen vision, BF16, 16K, explicit assistant/EOS labels, no packing. Initial YAML is a proposal for the first run, not a tuned optimum. One H200 per experiment; separate independent runs if a second GPU is available. No automatic external sync or publication of private logs, checkpoints or holdouts.

## Candidate data export

```sh
node scripts/validate_phase1_training.mjs verify-raw pilot
node scripts/export_phase1_sft_candidate.mjs self-test
python3 scripts/phase1_sft_tokens.py self-test
mkdir -p ~/automotive-runs
node scripts/export_phase1_sft_candidate.mjs export ~/automotive-runs/pilot-candidate-v1
```

The exporter replays the frozen planner and validated revision overlay, joins exactly 828 positive and 207 no-call English records, and serializes the baseline system instruction and seen-only profile schemas. Immutable raw attempts are not edited. Candidate JSONL is **not authorized training data**. Audit metadata is separate from model inputs; no held-out schemas or evaluation utterances in candidate rows. Hashes and source commit are recorded. No new approval is claimed.

Tokenization uses the same non-thinking generation prefix as baseline and checks exact string and token prefix alignment, immediate EOS, prompt masking and the 16K budget (including baseline output reserve). A real tokenizer can fail these strict checks; investigate rather than relax silently. Synthetic self-test does not verify the official Qwen template.

## Gates before real SFT

1. Run official BF16 baseline on English dev and review failures.
2. Independent semantic adjudication for all 1,035 rows, including positives and revised negatives. Explicit per-row acceptance and exact text hashes. Resolve or report deficits; no automatic relabeling.
3. Private holdout isolation and leakage audit; public pilot is regression/dev only. Freeze the acceptance manifest and dataset hashes.
4. Validate the draft TRL runner with real tokenizer and CUDA forward/backward smoke; validate the checkpoint evaluator and run comparison. Use no external logging backend; Trackio local only.
5. Choose checkpoint by dev tool-calling metrics, not test or loss alone. Use IFEval for regression; BFCL and multi-turn scope pending context review.
6. Run pilot before main-scale expansion. Do not tune on final test.

Current increment: candidate exporter, tokenization contract, proposed YAML and draft TRL runner. No accepted dataset, real tokenizer run, measured checkpoint evaluation or GPU claim. Dependency lock to be resolved on compatible host. TRL pretokenized dataset with explicit labels and custom collator is the intended integration; verify preservation of labels end to end.

## Draft training runner

Install CUDA-compatible PyTorch first, then `pip install -r training/phase1.6/requirements.txt`. This is not a validated lock. The initial reference uses FP32 trainable parameter storage with BF16 autocast, no packing, one visible GPU. Custom collator preserves labels, and Trackio is initialized locally without native integration defaults.

```sh
python3 scripts/train_phase1_qwen35.py self-test
CUDA_VISIBLE_DEVICES=0 python scripts/train_phase1_qwen35.py smoke --out ~/automotive-runs/sft-smoke-v1
# Only AFTER independent review, holdout audit and baseline approval:
CUDA_VISIBLE_DEVICES=0 python scripts/train_phase1_qwen35.py pilot \
  --candidate ~/automotive-runs/pilot-candidate-v1 \
  --baseline ~/automotive-runs/baseline-v1 \
  --approval ~/automotive-runs/approval.json \
  --out ~/automotive-runs/sft-pilot-v1
```

Approval is a private manual attestation, not a generated or cryptographically authenticated reviewer identity. Required JSON fields: candidate_manifest_sha256, semantic_review="independent_completed", reviewer (nonempty), holdout_leakage="passed", holdout_audit_sha256, baseline_manifest_sha256, baseline_review="approved_for_pilot", rows (all 1035 objects with id, disposition="accepted", utterance_sha256). Keep the underlying independent review and holdout audit records locally. The runner verifies matching hashes and row coverage; it cannot determine semantic truth or validate an attestation by itself. If any row requires revision, do not fabricate acceptance; revise the candidate and re-audit.

Checkpoint resume and evaluator source are available. No runtime compatibility claim for the unpinned TRL/Trackio versions; run GPU smoke and freeze a tested dependency set before pilot.

## Phase 1.7 — paired checkpoint dev evaluation

Use the current runner for both base and trained models, on the same English dev subset, BF16 greedy and 16K cap. The model checkpoint must be from a completed approved pilot training run and match its saved file hashes. A new baseline is required if the evaluation code changed; run it before approving the training run. Epoch checkpoint names are recorded in the training manifest. Example:

```sh
python scripts/run_phase1_qwen35.py dev --track expanded --out ~/automotive-runs/baseline-v2
# After approved training, for each recorded checkpoint:
python scripts/run_phase1_qwen35.py dev --track expanded \
  --training-run ~/automotive-runs/sft-pilot-v2 --checkpoint final \
  --out ~/automotive-runs/dev-final-v2
python scripts/compare_phase1_results.py compare \
  --baseline ~/automotive-runs/baseline-v2 \
  --candidate ~/automotive-runs/dev-final-v2 \
  --out ~/automotive-runs/comparison-v2.json --trackio
```

Repeat --candidate for epoch checkpoints. Reports contain percentage-point deltas, exact paired improvements/regressions, seen/dev-unseen positive partitions, categories/domains/tools and provisional dev ranking. Ranking priority: macro positive tool exact match, no-call recall, overall exact match, format validity. No automatic claim of acceptance; review regressions and sparse group counts before locking a checkpoint. Conditional argument accuracy can change denominator. Trackio logging is optional and aggregate-only, not a model registry. Baseline and checkpoint evaluation should use the same GPU and software environment for timing comparisons; this comparator does not claim latency equivalence or compare timing. No public test evaluation or tuning. All run paths remain outside the repository. No CUDA validation yet.

## Experiment orchestration

The single-GPU runner separates preparation from actual pilot training. Preparation exports candidate data, runs CPU real-tokenizer preflight for all 1,035 rows, evaluates the official English BF16 baseline, and runs one synthetic TRL training step. It emits a deliberately **pending** approval template and stops. An independent reviewer must resolve all semantic checks, private holdout leakage checks and baseline review before training. Never bulk-change pending dispositions merely to satisfy a script.

```sh
python scripts/run_phase1_experiment.py self-test
python scripts/run_phase1_experiment.py prepare --gpu 0 \
  --config training/phase1.6/configs/pilot.yaml \
  --out ~/automotive-runs/prepared-v1
# Review candidate/audit.jsonl, baseline/report.json and the private holdout.
# Create a separate, independently adjudicated approval.json from the pending template.
python scripts/run_phase1_experiment.py run --gpu 0 \
  --config training/phase1.6/configs/pilot.yaml \
  --prepared ~/automotive-runs/prepared-v1 \
  --approval ~/automotive-runs/approval.json \
  --out ~/automotive-runs/pilot-v1
```

The run checks hashes, source commit, environment fingerprint and approval, trains, evaluates every saved epoch checkpoint and final checkpoint on the same English dev subset, then writes comparison.json and local Trackio metrics. The result is a provisional dev ranking, not approval for deployment or final test. Each stage has a log and an experiment.json journal. An error stops the pipeline and preserves artifacts; use a new output directory for a retry. If training completed but evaluation failed, use the evaluate mode with --training-run (the completed training subdirectory) and --baseline (the prepared baseline subdirectory) and a fresh --out. Trainer-state resume is available as described below.

Two allocated H200 devices can run separate experiments concurrently in separate shells, each with its own YAML, GPU token and output directory, sharing the same approved preparation. If a scheduler sets CUDA_VISIBLE_DEVICES, specify only an allocated token or omit --gpu if one device is visible. Never override the scheduler's allocation. No distributed training is implemented; a bounded explicit sweep is available below. Trackio uses its local store; concurrent multi-process behavior and CUDA runtime remain to be tested. Keep all run artifacts outside the public repository. The preparation and run must use the same source commit and identical pip freeze output.

GPU integration is pending. IFEval diagnostic source is available below; private final holdout evaluation remains separate work.

## Resume and bounded sweep

Every completed epoch checkpoint receives a separate atomic receipt recording the immutable experiment identity (source commit, YAML bytes, approval/baseline/data hashes, environment, base checkpoint and encoded dataset), Trainer step, and hashes of all files including optimizer, scheduler and RNG state. Only checkpoints with a complete receipt can resume. An interrupted save without a receipt is not recoverable by this path. Before resuming, stop the old process, use the same source, environment, approval and YAML, and specify a fresh output directory:

```sh
python scripts/run_phase1_experiment.py run --gpu 0 \
  --config training/phase1.6/configs/pilot.yaml \
  --prepared ~/automotive-runs/prepared-v1 --approval ~/automotive-runs/approval.json \
  --resume-from ~/automotive-runs/pilot-v1/training/checkpoints/checkpoint-N \
  --out ~/automotive-runs/pilot-resumed-v1
```

Replace N with the actual verified step. The runner copies verified earlier checkpoints (including optimizer states, requiring extra disk space) to the new run and uses Trainer.resume_from_checkpoint, without modifying the original. No automatic resume; no change of learning rate/epochs or cross-source resume; no completed-run extension. Trust only locally produced checkpoints, since optimizer/RNG files are PyTorch serialized state. Real Trainer checkpoint/resume and deterministic continuity require GPU smoke on H200. The CPU self-test uses dummy files only.

```sh
python scripts/sweep_phase1.py plan --sweep training/phase1.6/configs/sweep_lr.yaml
python scripts/sweep_phase1.py run --sweep training/phase1.6/configs/sweep_lr.yaml \
  --gpus 0 1 --prepared ~/automotive-runs/prepared-v1 \
  --approval ~/automotive-runs/approval.json --out ~/automotive-runs/lr-sweep-v1
```

Use only scheduler-allocated GPUs. The example is three learning rates with fixed epochs/seed, not an optimized search. Each wave launches at most one independent child per explicit GPU. If a child fails, finish the current wave and do not start another. Each experiment has separate YAML, logs and artifacts; sweep.json ranks best checkpoints on identical English dev, without automatic test evaluation. GPU allocation is scoped to this sweep, not a system-wide lock across independently launched sweeps. Trackio concurrent local writes still need runtime verification. All sweep/resume artifacts stay private.

## IFEval regression (separate from automotive checkpoint ranking)

Use the upstream EleutherAI [lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness) English ifeval task. Reference is the full 541 cases, zero-shot, non-thinking official chat template, BF16, greedy, batch 1, context 16384 and 2048 generated tokens (explicit project setting; do not assume comparability to leaderboards or earlier runs with other settings). HFLM receives the same explicitly loaded conditional-generation architecture as the automotive runner. No automotive system prompt, tool schemas, or reasoning stripping. Preflight each actual generation request to prohibit silent input truncation. Full runs require exactly 541 unique documents and requests. Record prompt/sample fingerprints, task source hashes, environment and model provenance. Report four standard metrics and the mean of the two strict metrics. This mean is a project diagnostic, not an additional official IFEval metric.

Install the updated requirements before preparing an automotive experiment; the dependency versions must be frozen after runtime smoke. Ensure NLTK resources needed by the upstream task are available locally.

```sh
CUDA_VISIBLE_DEVICES=0 python scripts/run_phase1_ifeval.py run --smoke \
  --out ~/automotive-runs/ifeval-smoke-v1
CUDA_VISIBLE_DEVICES=0 python scripts/run_phase1_ifeval.py run \
  --out ~/automotive-runs/ifeval-base-v1
# After automotive dev ranking is frozen, evaluate the selected checkpoint:
CUDA_VISIBLE_DEVICES=0 python scripts/run_phase1_ifeval.py run \
  --training-run ~/automotive-runs/pilot-v1/training --checkpoint final \
  --out ~/automotive-runs/ifeval-sft-v1
python scripts/run_phase1_ifeval.py compare \
  --baseline ~/automotive-runs/ifeval-base-v1 \
  --candidate ~/automotive-runs/ifeval-sft-v1 \
  --out ~/automotive-runs/ifeval-comparison-v1.json --trackio
```

Replace final with the actual locked dev-selected checkpoint name. Do not tune on IFEval examples or select epochs using this diagnostic. No hard regression threshold has been approved; report percentage-point changes and review before deciding if general data mixing is necessary. Smoke uses 8 cases, cannot be compared with full results. No actual lm-eval/Transformers GPU integration or full evaluation has run; verify HFLM constructor, chat rendering, NLTK resources and metric/result format on H200. CPU tests cover metric extraction, coverage fingerprint and pair rejection only. No data or logs uploaded externally.

## Pilot quality audit

The new CPU audit operates on the exported candidate and checks all 1,035 rows against its hashed audit metadata. It flags normalized exact matches and one-token-edit pairs (minimum four tokens), separated into same target, differing target and positive/no-call contrasts, with priority for differing targets under the same tool schemas. These are lexical review hints, not semantic duplicate detection or grounds for deletion.

```sh
python scripts/audit_phase1_pilot.py self-test
python scripts/audit_phase1_pilot.py screen \
  --candidate ~/automotive-runs/prepared-v1/candidate --out ~/automotive-runs/quality-screen-v1
python scripts/audit_phase1_pilot.py prepare \
  --candidate ~/automotive-runs/prepared-v1/candidate --out ~/automotive-runs/blind-review-v1
# After separate independent per-row reverse inference:
python scripts/audit_phase1_pilot.py reconcile \
  --candidate ~/automotive-runs/prepared-v1/candidate \
  --review-dir ~/automotive-runs/blind-review-v1 \
  --responses ~/automotive-runs/reviewer-responses.jsonl \
  --out ~/automotive-runs/review-evidence-v1.json
```

See training/phase1.5/quality/independent-review.md. The randomized review inputs exclude IDs encoding labels, expected calls, metadata and evaluation cases. Keep the private key separate. Reconciliation reports agreement, disagreement, uncertainty and missing rows but never accepts the dataset. The four positive review ledgers cover all 828 positives, and the negative ledger covers all 207 no-calls. The exporter applies 13 positive and 29 negative provisional revisions, with original utterances preserved in the raw archive. Independent reverse inference, semantic duplicate adjudication and private holdout audit are pending. Do not create an approval until those checks and baseline review are actually complete.

## Handover entrypoint

See [H200 handover](../../docs/h200-handover.md) and [OMP goal](../../docs/h200-omp-goal.md). Actual pinned-tokenizer preflight is integrated into preparation; CPU self-test uses synthetic tokenizer only. Actual tokenizer, CUDA and independent review remain unexecuted.

## SLURM / Enroot

The primary H200 environment uses sbatch and Enroot. See [container batch workflow](../../docs/h200-slurm-enroot.md) and scripts/slurm/h200-job.sh. Use immutable image/source and private shared mounts; prepare and approved pilot are separate jobs. For sweeps, prefer independent scheduler jobs rather than claiming physical GPU indices. No site-specific runtime validation yet.

Use `scripts/slurm/h200-enroot.sbatch` for the confirmed direct Enroot lifecycle; no Pyxis required. Stage the immutable HF cache and training image before submission, with site-specific options supplied locally. See the updated SLURM guide.

## Training image

The [Docker → Enroot guide](../../docs/h200-training-image.md) covers training/phase1.6/Dockerfile and scripts/slurm/build-training-image.sh, immutable base digests, preserved CUDA PyTorch and the offline batch handoff. CPU CI only checks script syntax/help; image build and H200 integration still need execution.

## Automatic model staging

Use `scripts/prefetch_phase1_model.py fetch --hf-home PATH` or `scripts/slurm/submit-h200.sh` to prefetch the pinned base before GPU allocation. The image builder supports optional HOST_HF_HOME for CPU prefetch with the built Docker image. GPU jobs verify a receipt and stay offline. IFEval/NLTK staging remains separate. See SLURM guide.

## Live Trackio dashboard

See [Trackio SSH / LAN guide](../../docs/h200-trackio-dashboard.md). Use scripts/slurm/start-dashboard.sh --local or --enroot on an approved CPU host. Loopback + SSH tunnel by default; approved non-loopback bind requires --allow-remote. Actual dashboard and VAST concurrent access still need validation.
