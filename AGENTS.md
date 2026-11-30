# AGENTS.md

## Mission

Research and evaluate a non-thinking, sub-1B on-device automotive voice-agent LLM. Phase 1 isolates single-turn, single-call tool selection and argument generation. Subsequent context-aware, multi-turn and multi-step experiments are separate milestones. Do not assume any proposed accuracy target has been achieved.

## Source contract

Use Jaeho211/automotive-api-catalog v0.1.0 at commit cd10ce47d4b7ec0f1d870fcea20987893901106e as the initial immutable source. Verify artifact hashes from its catalog/manifest.json when consuming files locally. Retain source IDs, names, signatures, annotations and evidence; do not invent API definitions or supported vehicle values. Do not modify the upstream catalog to suit a training experiment.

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

Phase 1.2: one-to-one raw property operation schemas and synthetic capability profiles are implemented. Maintain deterministic regeneration, strict argument validation and simulated-only bindings. Before dataset generation, Phase 1.3 must freeze seen/held-out tool groups, OOS/unavailable behavior, utterance-family partitions and evaluation metrics. Keep the audio extension outside the primary AAOS experiment unless explicitly reviewed. Do not assert runtime availability or permissions from a synthetic profile.
