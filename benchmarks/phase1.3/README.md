# Phase 1.3 — Single-turn benchmark contract (pilot v1)

## Frozen inputs

99 tools, 29 semantic families. Source-only track: 95 (67 seen, 10 dev-unseen, 18 test-unseen); expanded track: 99 (69/11/19). Same-property read/write and related semantic variants stay together; dev-unseen and test-unseen are disjoint. The primary strict holdout excludes both unseen sets from training candidate lists, even as distractors. Dev sees seen+dev-unseen, test sees seen+test-unseen. This differs from protocols permitting held-out schemas as negative candidates; any such experiment must be separate. Candidate lists are full eligible profile schemas, not oracle shortlists. Six synthetic profiles are used; no hidden vehicle state or profile ID is passed to the model. Profile-specific schema and tool availability are the observable context. Case-level masks are explicit benchmark interventions. Deterministic ordering depends on family ID, not gold. Paired counterfactuals share family and ordering seed. All translations and variants stay in the same split. The future generator must use only seen groups and a separate train-family inventory; no evaluation paraphrases, examples or held-out schema exposure. Exact duplicate checks do not prove semantic leakage absence; independently review near-duplicates before SFT.

## Pilot evaluation data

284 bilingual cases from 130 authored semantic families (142 Korean, 142 English), including 12 profile/mask counterfactual families and 99/99 positive tool coverage. Expanded: 54 dev, 230 test; 224 positive, 60 no-call. Source-only: 46 dev, 216 test; 204 positive, 58 no-call. English destination examples preserve explicitly spoken Korean place strings to test exact text copying, not a fully localized English navigation corpus. Cases are author-generated, not collected from real ASR or independently annotated. Positive coverage is deliberately sparse; this is a smoke/baseline pilot, not a statistically powered final benchmark. Test cases and labels are committed in this private repository and must not be used for prompt tuning, teacher prompting, SFT or model selection. Use dev only for tuning; lock model/settings before a test run. Future larger evaluation requires new independent families and review, never changing these pilot labels to improve scores.

## Response contract

Canonical evaluator input is JSON object with exactly `tool_calls` array, zero or one object containing `name` and `arguments`. No-call labels distinguish unavailable tool, unsupported argument, out-of-scope, needs clarification, and multi-call out-of-scope for analysis only; the model is not required to emit a reason. No partial execution on multi-call requests. Strict types/constraints; object keys unordered, arrays ordered, optional arguments not invented. Native tool-call model adapters must record actual raw output separately and normalize without repairing wrong calls. The JS parser uses JSON.parse (duplicate literal keys follow its last-value behavior); this limitation must be addressed if strict wire-level parsing is required. The metric is request recognition, not actual actuation, planner acceptance or completion. For source-only comparisons, derived-exclusive cases are excluded rather than relabeled; report matched case comparison separately from aggregate expanded score. Do not compare mismatched denominators as if identical. Model outputs and timings not yet measured. Token-count and latency capture is a Phase 1.4 runner responsibility.

## Reproduce

```bash
node scripts/phase1_benchmark.mjs --verify
node scripts/verify_phase1_pilot.mjs
node --test tests/phase1_benchmark.test.mjs
node scripts/evaluate_phase1.mjs self-test
node scripts/evaluate_phase1.mjs export expanded dev /tmp/phase1-dev.jsonl
# Runner writes one JSONL line per prompt: {"id":"...","response":"{...}"}
node scripts/evaluate_phase1.mjs score expanded dev /tmp/responses.jsonl /tmp/report.json
```

Exports exclude gold, category, family ID and profile metadata; opaque case ID is bookkeeping only and must not be rendered into model input. Use model-native template or explicitly serialize schemas; do not pass tool names inferred from case IDs. Scores report exact match, positive tool selection and conditional argument accuracy, no-call recall, false rejection, schema/format validity, unknown/known-unavailable calls, macro positive tool exact match and subgroup metrics. Oracle and always-no-call are evaluator self-tests, not model performance. Phase 1.4: baseline on pretrained sub-1B models, fix prompt/decoding on dev, document token count/latency/template and constrained decoding compatibility; Phase 1.5 creates label-first train data only after baseline. No actual SFT or model run in Phase 1.3.
