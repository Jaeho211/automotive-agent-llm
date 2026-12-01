# Phase 1.5.1 — Label-first SFT dataset specification v1

Status: specification only. Owner decisions (2026-12-01): Korean/English 50:50, direct/conversational/short/indirect speech, uniform per-tool positive allocation, ChatGPT chat UI as teacher. ASR noise is a separate experiment. Student: Qwen/Qwen3.5-0.8B, non-thinking SIP. See [policy.json](policy.json). No training data or teacher batches have been generated. Phase 1.4 model inference remains pending; do not start main generation or SFT before baseline review.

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

## ChatGPT chat UI teacher protocol

The teacher only authors utterances from a restricted request packet. Use a separate fresh chat (Temporary Chat where available); do not attach the full repository, web dashboard, split files containing unseen schemas, any evaluator artifacts, or past project conversation containing evaluation content. Ask teacher not to browse, use connectors or retrieve prior conversations. This reduces direct leakage, but cannot prove lack of pretraining exposure. No real vehicle actuation, personal data or confidential OEM data in ChatGPT. Do not automate UI scraping; manual copy/paste or upload/download of small synthetic request batches.

Suggested batch size 32 request slots (adjust if output truncates, preserve IDs and track all attempts). Batch content: batch ID, request ID, language, style, a minimal seen intent description, exact required values and meaning of the selected area, and for negative slots an explicit scenario condition. Do not supply whole registry; only necessary seen definitions/arguments. Deterministic labels are maintained on the research side and are not editable by teacher. The teacher returns only JSONL records with exactly request_id and utterance. No generation of labels, tool names, schema, explanations or alternate actions in returned records. Do not let teacher choose the distribution, infer extra arguments, or create requests outside the planned slots. If an utterance cannot be written unambiguously, return the same request_id with empty utterance; reject and retry that slot. Copy raw response unchanged and log batch provenance (UI displayed model if known, date, prompt template version/hash, input hash, raw output hash, attempt, review disposition). If the product does not expose checkpoint/decoding settings, record unknown; do not claim deterministic regeneration. Accepted samples can be reproduced from saved files, not necessarily regenerated identically. Separate generation chats from evaluation review. Any teacher reviewer sees seen-only labels/utterances and minimal constraints; private holdout checks run offline by separate reviewer.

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

Phase 1.5.2 implements deterministic label/argument planning and teacher request packet export, with negative and leakage guard tests. Phase 1.5.3 generates a small manual teacher batch only after its seen-only packet is reviewed. Do not send any actual teacher batch in this specification commit. GPU baseline and final training choices remain pending.
