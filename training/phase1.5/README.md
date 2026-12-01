# Phase 1.5.1 — Label-first SFT dataset specification v1

Status: positive generation in progress. Owner decisions (2026-12-01): Korean/English 50:50, direct/conversational/short/indirect speech, uniform per-tool positive allocation, direct utterance generation by the research assistant (supersedes separate ChatGPT UI teacher). ASR noise is a separate experiment. Student: Qwen/Qwen3.5-0.8B, non-thinking SIP. See [policy.json](policy.json). Raw pilot responses exist; no finalized SFT corpus. Phase 1.4 model inference remains pending; do not start main generation or SFT before baseline review.

## Allocation

Primary track is expanded. Reuse frozen Phase 1.3 tool split and profile exports, without reading evaluation utterances or labels during generation. The 69 seen tools yield a positive allocation of 3 slots per tool/language/style (pilot) or 12 (main). There are 2 languages and 4 styles, hence 24 or 96 positives per tool. Uniformity applies to accepted positive rows, not raw attempted teacher outputs, profile counts, argument values or negative categories. Reserve 20% no-call as a provisional design, not owner-confirmed empirical frequency.

| Tier | Positive | No-call | Total | Per language | Positive per tool |
|---|---:|---:|---:|---:|---:|
| Pilot | 1656 | 414 | 2070 | 1035 | 24 |
| Main | 6624 | 1656 | 8280 | 4140 | 96 |

Main is a nested expansion of the accepted pilot, not a separate resampled corpus. The exact negative-category allocations and feasible argument/profile quotas are determined in Phase 1.5.2 from schemas. Balance negatives per language (207 or 828 each); distribute among the five categories as evenly as feasible without inventing invalid examples. For source-only ablation construct an independent matched projection, remove derived-exclusive examples and derived schemas, and revalidate negative meaning; do not mix track denominators or train on held-out tools. Scaling tiers and 20% negative rate are provisional and must be reviewed after baseline/pilot.

## Utterance semantics

- direct: explicit command or question.
- conversational: natural spoken request, polite or colloquial.
- short: elliptical but unambiguous; all necessary information is explicitly present.
- indirect: natural motivation/desire plus an unambiguous requested action and explicit required values. Do not convert ambiguous wishes into positive labels.
- no ASR injection, history, current state inference, unstated defaults, relative adjustment that requires current state, compound positive calls, or actual control.

Example (illustrative, not a corpus row): the same seen HVAC setpoint label can be expressed by different styles when driver area and 23 degrees Celsius are explicit. Do not use examples from this documentation or the dashboard as seed utterances. Short does not waive required arguments; indirect does not imply guessing. Natural Korean and English should be authored independently, not mechanically translated. A bilingual semantic family can include different natural formulations; record family links and keep family groups together in any training subset split.

## Label-first planning

A deterministic generator (Phase 1.5.2) produces immutable request records before the teacher receives anything. Use seeded RNG, stable order, versioned schema hashes and training-only intent families. Each positive request has an exact canonical gold with one available seen tool and all required arguments. Enumerate finite enums/areas; cover booleans and enum variants where feasible, numeric minimum/maximum/interior and allowed steps, explicitly supplied text and ordered arrays with bounded lengths. Never invent a missing default. Keep map/location and vehicle data fictional or public generic, never actual private occupants or location histories. Profile selection must match declared capability, including parked-only restrictions. For read tools with no args or limited combinations, slots may share a canonical label; do not claim distinct intents merely from paraphrases. Track label signatures, semantic family and surface style separately. Use constrained sampling or explicit hand-authored valid tuples for complex schemas. If coverage exceeds quota, report uncovered values instead of claiming exhaustive coverage.

Full candidate list = all profile-available seen tools, ordered deterministically independent of gold. Never include either unseen partition in training requests, teacher payloads, distractors, validation prompts, or serialized student input. Profile ID, family ID, category and provenance are metadata only, not model-visible. Keep the same system instruction and SIP serialization as the baseline; emit only canonical tool_calls JSON as the assistant target. No extra rationale or thinking. Mask prompt tokens from loss; verify tokenized assistant span and EOS against actual Qwen template during training integration.

No-call gold is always {"tool_calls":[]}. Store category and a structured scenario privately for auditing, not as model output. Negative categories:
- unavailable_tool: request a seen tool absent in a chosen profile, or mask a seen tool under an explicit recorded benchmark-compatible intervention (only when justified and validated).
- unsupported_argument: seen available tool but explicit invalid value, area, enum or unsupported combination. No near-value approximation.
- needs_clarification: genuinely missing required value/area or ambiguous referent; implicit or relative requests needing absent state may fit here.
- out_of_scope: unrelated request or capability outside selected seen scope; do not use held-out tool definitions or construct negatives by copying held-out intents.
- multi_call_out_of_scope: independently valid seen requests requiring multiple calls, no partial execution.

For negatives, verify no other available single tool can satisfy the whole request. Ensure OOS does not encode a systematic negative association with a held-out capability. Build counterfactual pairs from training-only families, preserving utterance if capability masks change and recording the intervention. Use category-specific rules, manual review and exact profile context. Never teach unsupported actions to be positive.

## Direct generation protocol (v1.1)

The owner canceled the separate ChatGPT teacher-chat workflow on 2026-12-01. The research assistant now authors utterances directly from reviewed, seen-only fixed-label packets, checks structure, self-reviews semantics, and commits synthetic response artifacts and review metadata directly. No manual file transfer or separate chat is required. Preserve request IDs, language, style and exact arguments. Never use evaluation examples or held-out schemas as seeds, and do not retrieve held-out cases during generation. This research conversation may already contain held-out schema information; context isolation is not guaranteed and self-review is not independent. Private final holdout and independent semantic adjudication are necessary before final acceptance. No physical actuation, personal or confidential OEM data.

Use 32-slot batches initially, with explicit selection of distinct planned IDs. Return exactly request_id and utterance in raw JSONL. Retain immutable raw responses, selected request packets, generation provenance, and review dispositions; do not silently overwrite or relabel. Avoid ambiguous short requests, artificial indirect motivations, repetition, percentages when schema uses raw synthetic units, implied values, relative requests and unordered waypoint changes. Exact checkpoint and decoding parameters may be unknown; record this limitation. Strict structural ingestion, independent adjudication, evaluation leakage checks and SFT serialization remain future gates. The owner previously authorized publishing synthetic training responses in the public research repo; publish only reviewed-for-disclosure synthetic artifacts, not private run outputs, confidential data or evaluation materials.

## Records and artifacts

Proposed canonical generator artifacts under a local run directory (outside tracked repo by default):
- plan.jsonl: request_id, family_id, language, style, profile, category, expected canonical tool_calls, argument sampling tags, optional explicit mask, intent description, seed and source fingerprint.
- teacher_batches/: allowlisted prompt packets; raw teacher outputs and provenance, immutable attempt files.
- accepted.jsonl: id, family_id, utterance, language, style, profile, category, tool_calls, plan_id, provenance reference, validation status.
- rejected.jsonl: slot ID, reason, attempt and disposition; preserve raw output separately.
- training.jsonl: model messages and canonical output, generated from validated records with seen-only schema candidate lists.
- preview.jsonl: allowlisted adapter fields id, family_id, utterance, language, profile, tool_calls for the existing dashboard local file importer.
- manifest.json / summary.json: inputs and output hashes, seed, accepted/rejected counts, coverage by language/style/tool/profile/category, argument coverage, duplicate and leakage-check results.

Schema field names and exact serialization are proposed contracts for Phase 1.5.2, not implemented here. Preview is not authoritative SFT data. Public website displays specification and aggregate counts only; do not automatically upload teacher prompts, raw responses, accepted rows or training/evaluation files.

## Acceptance and independent holdout

Before accepting a batch: strict JSON (reject duplicate keys and extras), exact request IDs/coverage, language/style compliance, nonempty normalized utterances, no extra or contradictory semantic requests, exact label preservation via independently reviewed interpretation, strict schema validation, profile availability, no held-out schema candidates, no leakage from benchmark examples, no duplicate normalized utterance within same effective context. Identical text under intentionally paired profiles is allowed only with explicit family linkage and validated different context. Distinct paraphrases of the same intent are not independent semantic families. Review every pilot row; for main corpus define independent sampling, adjudication and rejection thresholds before generation, with all structural gates applied to every row. Never auto-relabel a wrong utterance to fill a quota; regenerate or record deficit. No pass claim until actual checks run. Check cross-family semantic near-duplicates offline; similarity alone is not proof of leakage or semantic correctness.

The original public 284-case pilot is useful for regression/baseline only; the repository exposure means its labels are public, and the public dashboard exposes held-out schemas. Keep a fresh private final benchmark, independently authored and isolated from teacher/SFT, with group holdout and new utterance families, provenance and immutable split. Existing pilot labels are not teacher prompts or SFT inputs. Final test remains locked until model/config selection. The fresh holdout must be designed before final test and cannot be generated from training paraphrases. For strong claims about unseen tools, consider additional privately reserved schemas in a separate protocol; distinguish project-specific non-exposure from absolute model novelty.

## Next milestone

Phase 1.5.2 implements deterministic label/argument planning and teacher request packet export, with negative and leakage guard tests. Phase 1.5.3 generates a small manual teacher batch only after its seen-only packet is reviewed. No teacher batch was sent in the specification commit. GPU baseline and final training choices remain pending.

## Phase 1.5.2 — implemented positive planner

`scripts/plan_phase1_training.mjs` consumes the frozen registry and profile schema exports through the Phase 1.3 hash-verified loader. It does not load evaluation cases. For each seen tool, enumerate valid discrete schema values, finite numeric grids, bounded fictional destination strings, optional waypoint presence/length, and explicit map-pose alternatives. Reject unsupported schema constructs, repeated waypoint values and routes whose destination repeats a waypoint. Select candidates using deterministic coverage-weighted scoring and seeded tie breaks; prioritize unvisited profiles, enum/area values, numeric boundaries and label diversity. Profile counts are intentionally not uniform because availability differs. No candidate schema from either unseen split is included. Candidate names are alphabetically fixed per profile, independent of target; full schemas are reconstructed later for SFT. This is a specified training ordering, distinct from the pilot evaluator's per-family hashed ordering; the later serializer must document this difference and any order augmentation.

Each round creates one slot per seen tool, language and style. Pilot 3 rounds; main 12 rounds, with pilot as exact prefix at the same seed. Label-family IDs group identical tool+canonical argument values across styles and profiles, not guaranteed independent semantic intents. Fictional place strings are language-specific. Marginal feature coverage is computed against the finite candidate bank, not against the entire space of possible natural-language inputs or all joint arguments. Numeric boundary tags merge across profiles; do not claim each profile-specific boundary or each language is independently fully covered. Teacher packets expose one seen intent description and exact supplied values only, not the candidate list, gold call name, unseen schema or evaluation data. Teacher must express every required value naturally and avoid extra actions; packet semantics still require review. The planner is not the semantic utterance validator.

```sh
node scripts/plan_phase1_training.mjs self-test
node scripts/plan_phase1_training.mjs pilot /tmp/automotive-pilot-plan-v1
# Optional larger positive plan, same seed:
node scripts/plan_phase1_training.mjs main /tmp/automotive-main-plan-v1
```

Use a new directory outside the repository with an existing parent, clean tracked sources, and Node.js 20+. Optional third positional argument sets a nonnegative integer seed (default 20261201). Files: plan.jsonl (positive slots, fixed labels, candidate names and sampling tags), summary.json (counts and uncovered marginal features), teacher_batches/positive-NNNN.json, teacher-prompt.md, manifest.json (hashes and revision). Do not upload these to the public repo or use the public dashboard as teacher context. The research assistant consumes a reviewed seen-only packet, not the full plan or evaluation data.

In-session execution of the pure planner and self-tests against actual frozen registry/profile JSON passed; see planner-verification.json. Local CLI, Git hash-verified loader execution, and CI are separate gates. The positive plan has 1,656 slots and 52 suggested 32-row batches for the pilot; main has 6,624 slots. At the time of the Phase 1.5.2 planner verification no teacher utterances, accepted samples, training serialization, or negative labels were generated. The 414/1,656 negative counts remain provisional targets. The next step after planner verification was a small teacher batch and stress test; negative planning, strict ingestion and independent semantic validation remain pending. Do not initiate bulk generation or SFT until GPU baseline and pilot gates are reviewed.

## Phase 1.5.3 — direct generation stress test

The initial 32 raw responses remain unchanged. A second, nonsequential batch of 32 distinct existing pilot slots covers 8 seen tools, 16 Korean/16 English, and 8 per style. See `teacher_responses/requests/positive-stress-0001.json`, `teacher_responses/raw/positive-stress-0001-response.jsonl` and `teacher_responses/reviews/positive-stress-0001.json`. The actual planner was replayed at commit 43904aefc859eca4a477bf886b5330cd8f53ad47 with seed 20261201. In-session checks passed ID uniqueness, gold schema, profile availability, script-based language check, and normalized exact duplicate checks across both batches. Self-review marked 30 provisional passes and 2 for review (synthetic raw window position 50 is unnatural in speech). This is not a verified independent semantic score or final accepted corpus. No holdout leakage check has run. The first batch had four revision recommendations in prior conversation; it remains raw. Track 64 distinct raw positive slots of 1,656, not 64 accepted training examples. Future sequential batches must skip these IDs. Negative planning and validator implementation remain pending.

## Phase 1.5.4–1.5.5 — negative scenario planning and structural ingestion

`scripts/validate_phase1_training.mjs` builds deterministic no-call slots from the same seen-only positive planner and frozen profile exports. For a pilot/main nested prefix, the candidate bank is always the full main positive plan at the fixed seed, even for pilot negatives. This is a candidate bank, not generated main utterances or training samples. No evaluation cases are read by this script.

- unavailable_tool: valid seen call in an origin profile, absent in the selected profile.
- unsupported_argument: change exactly one bounded numeric field to a value outside the selected profile range; no repair or approximation. Enum/area-invalid cases are a later extension.
- needs_clarification: remove exactly one required field that has at least two valid alternatives under the same profile and other arguments. Missing singleton values are excluded.
- out_of_scope: generic non-vehicle topic/task bank, no held-out capability examples.
- multi_call_out_of_scope: two distinct valid seen calls from different domains in the same profile.

Pilot quotas are 84/84/82/82/82 in the order above; main 332/332/332/330/330. Exact 50:50 language balance, near-uniform category counts. Negative style distribution is not forced uniform. All gold outputs are empty calls. No-call structural scenario validation is not proof of natural-language no-call semantics: alternative tool interpretations, redundancy, naturalness and scenario overlap must be reviewed before acceptance. In particular missing Boolean intent can be reinterpreted as a read query; out-of-range heater values may be confused with cooling. Candidate bank deduplication uses the full scenario record (including original call and origin profile), not semantic equivalence. Do not interpret slot counts as unique semantic intents.

The raw batch index (`teacher_responses/batch-index.json`) lists exact expected IDs for each raw response file, including the nonsequential stress batch. The validator replays fixed plans; joins by ID rather than response order; rejects duplicate JSON keys, unknown/duplicate/out-of-batch IDs, blank or wrong-type fields, extra keys, control characters, normalized duplicate utterances and obvious script/language mismatch; rechecks frozen seen-only candidate lists, schema and profile constraints. Language is a script heuristic, not a linguistic classifier. Duplicate normalization is conservative global exact-text rejection, not semantic deduplication. Explicit paired-profile same-text counterfactuals need a later documented exception. No automated semantic inference, adjudication, benchmark leakage checks or SFT serialization implemented; joined rows are structural_pass_only, never accepted.

```sh
node scripts/validate_phase1_training.mjs self-test
node scripts/validate_phase1_training.mjs verify-raw pilot
node scripts/validate_phase1_training.mjs plan pilot /tmp/automotive-negative-pilot-v1
```

The last command writes negative-plan.jsonl, summary.json, 32-row seen-only request packets and a file-hash manifest to a new outside-repository directory. Default fixed seed 20261201. The command does not generate utterances. Preserve the positive and negative plans as separate artifacts. To register a new raw batch, add its expected planned IDs and raw file path to batch-index.json, then rerun verify-raw and the self-test. Do not edit previously committed raw attempts. Future revision handling needs an explicit attempt/adjudication ledger.

In-session pure planner/validator self-test against actual frozen registry JSON and both existing raw files passed, including invalid JSON/key/ID fixtures and negative prefix check. See [negative-verification.json](negative-verification.json). CI runs the Node entrypoint separately. 64 positive raw rows passed structural validation; 0 no-call utterances and 0 final accepted rows. Independent semantic adjudication, offline private holdout checks, baseline, and pilot completion remain pending.

## Pilot generation increment — 128 slots

Generated 96 previously unused positive slots and the first 32 negative slots directly (48/48 and 16/16 Korean/English). `positive-0002` is a generation increment identifier covering 96 slots, not a standard 32-row planner packet ID; use the exact IDs in the batch index. Original raw attempts are retained, selected packets and provisional reviews recorded. Total 160 positive + 32 no-call = 192 distinct raw slots; in-session strict structural replay passed all 192. Latest batch self-review: 112 provisional passes and 16 review-needed; this is not independent semantic adjudication. Earlier revision recommendations remain unresolved. No final accepted SFT data or leakage check yet. Negative examples include deliberately invalid numeric values and ambiguous omitted fields, so alternate valid interpretations require review. The new raw batches are public synthetic training artifacts; never use public data as private final holdout.

## Pilot generation increment 2 — 128 slots

Added 96 previously unused positive and 32 no-call slots directly (64 Korean / 64 English). Cumulative 256 positive + 64 no-call = 320 unique raw slots, covering 36/69 seen positive tools. Strict structural replay passed all 320 in-session. Latest batch first-pass self-review: 100 provisional passes and 28 review-needed; not independent adjudication. Flagged ambiguous HVAC settings, raw window units, omitted area/default interpretations and unsupported values that may map to other tools. Raw responses, request packets, review metadata and exact expected IDs are versioned. No independent semantic review, private holdout leakage check or final SFT acceptance yet. Previously flagged rows remain unresolved.

## Pilot generation increment 3 — 128 slots

Added 96 previously unused positive and 32 no-call slots (64 Korean / 64 English). Cumulative 352 positive + 96 no-call = 448 unique raw slots, covering 48/69 seen positive tools. Strict structural replay passed all 448 in-session. Latest batch first-pass self-review: 103 provisional passes and 25 review-needed; not independent adjudication. Focus: HVAC power, seat heating/ventilation, measured versus target temperature, odometer versus remaining range, footwell illumination versus switch setting, and window child lock. Flagged ambiguous missing-area or toggle requests, technical raw window positions, and potentially unclear phrasing. Original raw responses and exact expected IDs remain versioned. Independent semantic review, holdout leakage check, final acceptance, and SFT remain pending.

## Pilot generation increment 4 — 128 slots

Added 104 previously unused positive slots and 24 no-call slots (64 Korean / 64 English). Cumulative 456 positive + 120 no-call = 576 distinct raw slots, covering 59/69 seen positive tools; 24 raw negative slots per category. The in-session replay of the repository planner and structural validator functions against all raw responses passed 576/576, using the previously inspected unchanged schema-check function and policy allocation values; the full Node CLI/CI is a separate check. Latest self-review: 99 provisional passes and 29 review-needed. Focus: window position, wiper state, named destinations, ordered waypoint coordinates, maneuver preference, trip pause/resume, display units, charging limit, locks, HUD and climate setting. Technical coordinate requests, ambiguous missing values, trip pause versus roadside stop, and raw window values need independent semantic review. Earlier review flags remain unresolved. No holdout leakage check, final acceptance, or SFT yet.

## Pilot generation increment 5 — 128 slots

Added 104 previously unused positive slots and 24 no-call slots (64 Korean / 64 English). Cumulative 560 positive + 144 no-call = 704 distinct raw slots, covering all 69/69 seen positive tools. The previous 576-row CI and Pages deployment succeeded. The actual frozen planner and structural validator passed all 128 new rows; the strict JSONL parser, expected IDs, global normalized duplicates and script-language counts were then checked across all 704 rows. One exact duplicate against an existing no-call utterance was rewritten in the staged new positive batch before publication, preserving its fixed label. The full cumulative Node validator is run by CI after commit. Latest self-review: 108 provisional passes and 20 review-needed; not independent adjudication. Full tool coverage does not establish full argument coverage, semantic accuracy, or model performance. Independent review, leakage check, final acceptance, and SFT remain pending.

## Pilot generation increment 6 — 128 slots

Added 104 previously unused positive slots and 24 no-call slots (64 Korean / 64 English). Cumulative 664 positive + 168 no-call = 832 distinct raw slots, covering 69/69 seen positive tools. The previous 704-row CI and Pages deployment succeeded. The actual frozen planner and structural validator passed all 128 new rows; strict JSONL parsing, expected ID matching, normalized duplicate checks and script-language counts were checked across all 832 rows. Two exact duplicate English queries were rewritten in the staged positive batch before publication without changing their fixed labels. Full cumulative Node validator is run by CI after commit. Latest same-assistant review: 108 provisional passes and 20 review-needed. Focus: second-round variation across lighting, door and lock states, distance and battery display units, engine oil and coolant, measured outdoor temperature, charging limit and charging status. Raw position values, implicit area/defaults, and unit/energy distinctions still require independent semantic review. No independent adjudication, holdout leakage check, final SFT acceptance or model evaluation is claimed.

## Pilot generation increment 7 — 128 slots

Added 104 previously unused positive slots and 24 no-call slots (64 Korean / 64 English). Cumulative 768 positive + 192 no-call = 960 distinct raw slots, covering 69/69 seen positive tools. The previous 832-row CI and Pages deployment succeeded. The actual frozen planner and structural validator passed all 128 new rows; strict JSONL parsing, expected ID matching, normalized duplicate checks and script-language counts were checked across all 960 rows. No exact normalized duplicate rewrites were needed. Full cumulative Node validator is run by CI after commit. Latest same-assistant review: 97 provisional passes and 31 review-needed. Focus: charging state/time/capacity, hazard/headlight/high-beam states, HUD enable setting, compressor/automatic climate/defrost/coupling settings, fan level and maximum cooling. Technical phrasing, implicit areas, unit conversion responsibilities and unsupported raw window values require independent semantic review. No independent adjudication, holdout leakage check, final SFT acceptance or model evaluation is claimed.

## Pilot generation increment 8 — 128 slots

Added 104 previously unused positive slots and 24 no-call slots (64 Korean / 64 English). Cumulative 872 positive + 216 no-call = 1088 distinct raw slots, covering 69/69 seen positive tools. The previous 960-row CI and Pages deployment succeeded. The actual frozen planner and structural validator passed all 128 new rows; strict JSONL parsing, expected ID matching, normalized duplicate checks and script-language counts were checked across all 1088 rows. No exact normalized duplicate rewrites were needed. Full cumulative Node validator is run by CI after commit. Latest same-assistant review: 97 provisional passes and 31 review-needed. Focus: climate and seat controls, measured versus target temperature, range versus odometer, footwell illumination versus switch mode, window child lock versus door child lock. Raw window positions, implicit areas, unsupported fan values and short query prosody require independent semantic review. No independent adjudication, holdout leakage check, final SFT acceptance or model evaluation is claimed.
