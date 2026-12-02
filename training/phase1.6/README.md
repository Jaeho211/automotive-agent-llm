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

No checkpoint resume yet; checkpoint evaluator source is available. No runtime compatibility claim for the unpinned TRL/Trackio versions; run GPU smoke and freeze a tested dependency set before pilot.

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
