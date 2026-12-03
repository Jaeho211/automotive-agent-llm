# AGENTS.md

## Mission

Research and evaluate a non-thinking, sub-1B on-device voice-agent LLM for autonomous-driving-capable vehicles, not merely ADAS/lane-keeping vehicles. The target is an occupant-facing interface to cabin functions, high-level driving maneuvers and trip/mission requests. See [research target](docs/research-target.md). The LLM is not a planner or safety controller; SAE level and ODD remain deployment-specific. Phase 1 isolates single-turn, single-call tool selection and argument generation. Subsequent context-aware, multi-turn and multi-step experiments are separate milestones. Do not assume any proposed accuracy target has been achieved.

## Source contract

Use Jaeho211/automotive-api-catalog v0.1.0 at commit cd10ce47d4b7ec0f1d870fcea20987893901106e as the initial immutable source. Verify artifact hashes from its catalog/manifest.json when consuming files locally. Retain source IDs, names, signatures, annotations and evidence; do not invent API definitions or supported vehicle values. Do not modify the upstream catalog to suit a training experiment. Autonomous-driving source extension is separately pinned in selection/autonomous-driving/candidates.json; do not treat draft declarations as released or executable APIs.

## Phase 1 research scope

- Phase 1.1: select source-backed API operations, document decisions and rejected/deferred operations, count distinct properties, operations and source surfaces separately.
- Phase 1.2: define one schema per selected raw operation (property read/write or exact service method overload); keep this registry independent of later semantic/composite tool experiments.
- Phase 1.3: freeze seen, held-out tool, unavailable and out-of-scope evaluation definitions before training data generation. Group related read/write operations and paraphrase families where needed to prevent leakage.
- Phase 1.4–1.8: evaluate base models, generate label-first Korean/English SFT data, train, compare and assess INT4/on-device performance. Define reproducible protocols and gates before each experiment.

Phase 1 assumes independent utterances and zero or one tool call. No history, sensor context, relative adjustments requiring current state, multiple API calls, live vehicle control or tool-result reasoning. Use synthetic, explicitly documented capability profiles in later phases for supported areas, units, ranges, enum subsets, permissions and availability. Never equate a standard property with a supported vehicle capability. Safety-sensitive operations must be simulated and never authorize real vehicle actuation.

## Engineering rules

Use deterministic scripts and machine-readable records. Separate raw evidence, research selection, tool schema, training and evaluation. Keep source-only, quarantined, deprecated, test-only and unverified APIs outside the default benchmark unless explicitly reviewed. Record why an operation is excluded or deferred. Count one source property separately from its read/write operations; do not optimize to match a paper's arbitrary tool count.

Before completing a milestone, inspect actual source, validate all references and coverage, test negative cases, verify generated outputs, report actual command results and limitations. Never claim a test ran if it did not. Do not force-push, change visibility or publish external releases without authorization. Keep technical docs/code and commits in English, discussion may be Korean.

## Current milestone

Phase 1.3 freezes the initial 99-tool benchmark in benchmarks/phase1.3. Respect the 29 grouped families and strict schema holdout: seen 69, dev-unseen 11, test-unseen 19; source-only 95. Never train on or prompt teachers with evaluation utterances/labels, or expose held-out schemas during primary SFT. Use dev for tuning; test only for locked evaluation. Keep derived-exclusive cases separate in source-only comparisons. The bilingual pilot is not a final independently reviewed benchmark. Phase 1.4 evaluates pretrained models before training. No live execution, planner/safety claim, or test-set optimization.

## Phase 1.5.1 specification

Follow training/phase1.5/policy.json and README.md. Owner choices: ko/en 50:50, direct/conversational/short/indirect, uniform seen positives, direct research assistant generation (v1.1; replaces manual ChatGPT teacher). Use only reviewed seen-only request packets; never use full registry or public dashboard as generation context. Existing conversation context is not isolated; self-review is provisional. Pilot/main counts and negative ratio are provisional. Public pilot is exposed; reserve independent private final evaluation. Raw pilot batches exist; no finalized corpus.

Phase 1.5.2 implements positive-only deterministic planning and seen-only teacher packet export. `node scripts/plan_phase1_training.mjs self-test` is the local gate. Raw batches exist; no finalized corpus. Negative slots remain planned counts, not generated labels. Keep private plans and evaluation data outside public sources; owner-authorized synthetic raw response and reviewed packet artifacts may be committed. Skip already generated IDs in subsequent batches. Review pilot teacher batches before bulk generation.

Phase 1.5.4–1.5.5 adds deterministic negative scenario planning and strict structural raw ingestion. Run `node scripts/validate_phase1_training.mjs self-test` and `verify-raw pilot`. Never interpret structural pass as semantic acceptance. New raw files require exact planned IDs in the batch index; preserve original attempts. No-call scenarios need individual semantic adjudication, and no final training serialization is authorized yet.

## Phase 1.5.6 — Frozen request consumption

Owner-approved execution change (2026-12-02): the assistant must consume only the fixed, seen-only request records in `training/phase1.5/frozen_requests/`, subtracting the latest batch-index IDs. No per-batch local planner or Node execution is required. The frozen planner/validator and seed are unchanged; CI replays them and verifies exact snapshot projections plus all raw data. Author 32–64 rows when feasible, maximum 128, preserve language/label quotas and raw provenance. Stage each batch as a single commit on a candidate branch from current main; run the existing verification workflow on that exact SHA. Promote the validated commit to main only with the expected-head lease, without rewriting history. If CI fails, main moves, or checks are unavailable, stop promotion and resolve safely. Record precheck versus official CI distinctly. No independent semantic acceptance or training is implied.

## Phase 1.5.7 — English-first execution (owner decision 2026-12-02)

Supersedes the bilingual generation schedule, not the frozen bilingual plan. Preserve all existing Korean raw utterances and their metadata; do not consume further Korean slots until separately approved. Use only unused English records from the existing frozen packets (maximum 128 per batch). Keep the original seed, 50:50 planner weights, tool split, profiles and gold labels unchanged for reproducibility. The active English pilot target is 828 positive + 207 no-call = 1035; 864 English raw records exist at cutover (692 positive + 172 no-call), leaving 171. The Korean 864 records and 171 unused Korean slots are deferred, not deleted. English-only baseline, semantic adjudication, leakage checks, SFT serialization/training and evaluation precede any Korean expansion. Never mix Korean rows into the active SFT dataset. Use the same English evaluation subset before and after training; retain the frozen bilingual benchmark unchanged. No main-scale generation or SFT before the existing baseline and acceptance gates. Candidate CI and expected-head promotion remain required.

## Phase 1.5.8 — English primary research plan

Owner decision: English-only is the formal active plan, not an optional filter. Policy v2.0 declares en=1; planner CLI and negative planner export only English rows; original bilingual algorithm is retained solely as an internal deterministic replay source to preserve historical IDs, arguments and raw data. Generate only unused IDs in training/phase1.5/english_requests/ (171 English requests at cutover). Historical frozen_requests is audit/replay only. Korean 864 raw rows remain archived and are excluded from primary SFT, evaluation and active progress. Korean extension requires separate owner approval, plan and regression evaluation. Active pilot 1035, main 4140 (gated). Dashboard and evaluator default to English. Do not access historical evaluation examples during generation.

## Phase 1.6 preparation (owner decision 2026-12-02)
Use TRL + Transformers + PyTorch/Accelerate + HF Datasets, Trackio local-only, YAML experiment configs. See training/phase1.6/README.md. Candidate export does not approve SFT: independent semantic acceptance, leakage audit and English dev baseline review remain mandatory. First training proposal: full text path, frozen vision, BF16, max 16K, explicit assistant/EOS labels, no packing. Keep logs/checkpoints/holdouts outside public repository. No test-driven model selection.

## Phase 1.7 and main-first code workflow (2026-12-02)
Owner requested main-first implementation for small source changes. Record CPU CI and GPU verification separately; do not block source commits on unavailable GPU. Preserve the candidate/expected-head gate for raw data generation. Use expected-head fast-forward updates, no force push. Local checkpoints are evaluated only against the approved English dev baseline using matching prompts, evaluator hashes and decoding protocol. Provisional dev ordering is not final acceptance. Keep test locked and private artifacts outside the repository.

## Phase 1.7 orchestration
Use scripts/run_phase1_experiment.py prepare for candidate export, English baseline and synthetic CUDA training smoke. It stops at awaiting_independent_approval; never auto-accept the template. Run only with an independently approved hash-bound manifest and private holdout audit; use the same preparation, source commit and dependency environment. Evaluate all recorded checkpoints on dev and report provisional ranking. Separate GPU runs may reuse approved preparation, but must use distinct output directories and scheduler-allocated GPU tokens. No automatic final-test evaluation, no silent retries. See training/phase1.6/README.md.

## Resume and sweep
Only resume stopped interrupted local training from a complete hash-verified Trainer receipt, with identical approved data, YAML, source, environment and base checkpoint. Never load untrusted optimizer/RNG pickle state. Use a fresh output directory; preserve old artifacts. Explicit sweep configurations are bounded, allocated-GPU-only, fail after a failed wave, and rank English dev only. No automatic test or model acceptance. GPU resume continuity and Trackio concurrent operation remain unverified.

## IFEval diagnostic
Use scripts/run_phase1_ifeval.py for full 541-case English IFEval before/after SFT, non-thinking BF16 and 16K with 2048 output budget. This is a separate regression diagnostic, not a checkpoint selection objective. Run smoke and verify dependency versions on H200; do not claim measured results before execution. Never expose IFEval samples in training/teacher prompts or tune on the benchmark. Report strict and loose metrics plus strict mean, with paired fingerprints and local Trackio only.

## Pilot quality evidence
Use scripts/audit_phase1_pilot.py for full candidate lexical screening, opaque randomized blind input export and post-review reconciliation. No automated agreement, same-assistant review, or lexical scan constitutes independent approval. Preserve profile-conditional and minimal-pair contrasts. Keep review keys and private holdout outside repo. Independent reviewer must not see gold/planner/other rows. Existing negative and partial positive review ledgers are provisional. No training approval generated.

## Combined pilot revision candidate
Apply the exact 13 positive and 29 negative provisional wording overlays through the existing structural validator and candidate exporter. Never edit raw archives or fixed labels; revalidate all 1,899 raw/overlay records and English coverage. Full same-assistant review is not independent semantic approval. Do not scale or start pilot SFT without the existing approval and baseline gates.

## H200 handover
Start with docs/h200-handover.md and docs/h200-omp-goal.md. Prepare must pass actual pinned Qwen token preflight for all 1,035 rows before baseline/smoke and approval gate; no truncation or fabricated evidence. No GPU or independent-review claim before actual execution. Do not override scheduler allocation or company network/storage policies.

## H200 execution target
Owner confirmed SLURM sbatch + Enroot. Use docs/h200-slurm-enroot.md and scripts/slurm/h200-job.sh inside approved container. No login-node training or driver changes, no guessed partition/account/GPU IDs, no automatic training submission after prepare. Preserve immutable image and source, identical environment and shared private mounts. Separate one-GPU jobs by default; site runtime still unverified.

## Direct Enroot launcher
Use scripts/slurm/h200-enroot.sbatch (host) and h200-job.sh (container). The site uses enroot create/start/remove, not a required Pyxis plugin. Stage offline pinned HF cache and approved training image. Do not commit site-specific paths/account/email or assume the vLLM serving image supports training. Host launcher verifies image SHA, unique container, one GPU and clean source; runtime validation remains pending.

## Training image build
Use training/phase1.6/Dockerfile and scripts/slurm/build-training-image.sh on an approved Docker/Enroot build host. Preserve NVIDIA torch/CUDA and pip constraints, record base digests and image checksum, use minimal build context. No model/data/credentials embedded, no GPU job from image builder. Build/Enroot/CUDA validation remains pending until actually executed.

## Model cache prefetch
Reuse the exact baseline MODEL/REVISION. Download only via approved connected environment, preserve standard HF cache and local hash receipt, verify before sbatch and inside offline GPU jobs. Never substitute a floating model or automatically chain training after preparation. IFEval resources remain separate. See scripts/prefetch_phase1_model.py and scripts/slurm/submit-h200.sh.

## Private dashboard
Use scripts/slurm/start-dashboard.sh and docs/h200-trackio-dashboard.md, same shared Trackio directory and validated package version. CPU-only approved host, loopback by default, explicit remote bind approval, no public share/sync/MCP or external logging. Verify actual VAST locking/live refresh before concurrent experiments. Do not publish private dashboard URLs or logs.

## Site environment configuration
Use docs/h200-environment.md and scripts/slurm/env.local.example.sh. Copy the example outside the public checkout, edit site values, source per SSH session, and re-source after image build to load the checksum from SHA256SUMS. No private paths, account values or credentials in commits. Keep cache and runs separate from source; do not override scheduler GPU visibility.
