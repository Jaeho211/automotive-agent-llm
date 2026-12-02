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
4. Implement approved-data serialization, TRL runner with custom collator, frozen vision parameter verification, real tokenizer and CUDA forward/backward smoke, checkpoint evaluator and run comparison. Use no external logging backend; Trackio local only.
5. Choose checkpoint by dev tool-calling metrics, not test or loss alone. Use IFEval for regression; BFCL and multi-turn scope pending context review.
6. Run pilot before main-scale expansion. Do not tune on final test.

Current increment: candidate exporter, tokenization contract, proposed YAML. No accepted dataset, real tokenizer run, training runner, checkpoint evaluation or GPU claim. Dependency lock to be resolved on compatible host. TRL pretokenized dataset with explicit labels and custom collator is the intended integration; verify preservation of labels end to end.
