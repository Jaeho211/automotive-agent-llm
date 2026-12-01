# Phase 1.4.1 — Pretrained baseline protocol v1

Status: Qwen3.5-0.8B selected; Phase 1.4.2 reference runner authored (2026-12-01). No inference, model download, license clearance, training, or board measurements have been performed. This contract complements the frozen [Phase 1.3 benchmark](../phase1.3/README.md). Do not change its cases, labels, profiles or split to improve scores.

## Model shortlist

Qwen3.5-0.8B is the sole primary model, selected by the project owner before any benchmark run. Other models in the original P0 shortlist are deferred optional controls, not required baselines. P0 is the original nominal sub-1B tier. P1 is optional, not required for the first baseline. Published model names are not audited parameter counts. Record exact loaded text-path and total parameters, including any unused vision components separately, before reporting results.

| Priority | Checkpoint | Role | Source |
|---|---|---|---|
| P0 | Qwen/Qwen3.5-0.8B | Primary candidate; text-only inputs; disable thinking via template | https://huggingface.co/Qwen/Qwen3.5-0.8B |
| P0 | Qwen/Qwen3-0.6B | Earlier Qwen generation control; disable thinking via template | https://huggingface.co/Qwen/Qwen3-0.6B |
| P0 | LiquidAI/LFM2-700M | Edge hybrid architecture control | https://huggingface.co/LiquidAI/LFM2-700M |
| P1 | LiquidAI/LFM2-350M | Smaller capacity control | https://huggingface.co/LiquidAI/LFM2-350M |
| P1 | Salesforce/xLAM-2-1b-fc-r | Specialized function-calling reference, separate size tier pending exact count and license review | https://huggingface.co/Salesforce/xLAM-2-1b-fc-r |

These are public post-trained checkpoints evaluated without project-specific SFT, not necessarily raw pretraining weights. No claim of comparable upstream training data, Korean support or automotive performance. LFM2's native Python-like call serialization differs from Qwen's. Qwen3.5 and LFM2-700M have public GGUF candidates (https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF and https://huggingface.co/LiquidAI/LFM2-700M-GGUF). GGUF availability is not proof of QNN/Hexagon support, fidelity or throughput. No third-party model-specific automotive fine-tunes in P0.

## Primary experiment: common schema-in-prompt (SIP), zero-shot

Use the existing evaluator exports as the only inference input. The runner accepts only id, messages, tools; id is never passed to the model. Keep the exported system instruction and user utterance unchanged. Append to system content a newline, the literal heading "Available tool schemas:" and compact JSON serialization of the complete exported tools array (UTF-8, no ASCII escaping, preserve input order). Render with each model's official chat template without separately passing tools, so the schema is included exactly once. Request non-thinking where supported; inspect rendered template and generated tokens on a synthetic non-benchmark smoke case. Never strip generated reasoning to manufacture compliance. The primary response is the raw generated assistant text, excluding terminal special tokens only; no repair, fallback, extraction, retries on poor answers, grammar, or oracle retrieval. The only acceptable output contract is the existing zero-or-one tool_calls JSON object. Native syntax without valid canonical JSON is a primary-format failure.

Run BF16 (or report an explicitly separate FP16 track if unsupported), batch 1, greedy generation, max_new_tokens=256, no sampling or non-default penalties, no custom stop strings, no hidden context, no prefix caching between independent cases. Record explicit template settings (including enable_thinking=false for Qwen), actual EOS ids, model generation configuration, and all effective decoding settings. Preflight actual rendered token counts plus output budget against model and backend context limits; never truncate a schema or utterance. A context overflow, timeout, malformed output, or length cutoff is not a no-call. Report operational failures and denominator; a failed or truncated response must score as invalid, with raw text preserved separately. Require full case coverage; infrastructure failures invalidate the run for comparative claims until rerun under identical settings. Do not evaluate live vehicle operations.

HF Transformers direct generation is the reference runner implemented in Phase 1.4.2 (hardware validation pending). Resolve immutable checkpoint revision, tokenizer/template hash, model artifact/config hashes, library versions, device, dtype, and environment before each run. No unpinned remote code execution. Use official runtime-compatible implementations; record unsupported cases instead of silently changing models.

## Separate diagnostic experiments

- Native tool calling: official template with tools supplied once; same candidate list and utterance, semantically equivalent zero/one-call instruction. Define explicit native no-call behavior before running; ordinary prose cannot be silently mapped to no-call. Only strict lossless normalization to canonical schema; preserve raw output, reject ambiguous/multiple/invalid calls. Compare to SIP on dev only until configs are locked.
- Constrained JSON syntax: optional, independent dev ablation, never report as unconstrained model ability. No candidate-name or argument constraints unless labeled as an additional semantic-constrained track. No silent repair.
- GGUF/INT4 and target hardware: downstream separate evaluation using locked model, template and cases; distinguish quantization, runtime and device effects. No assumption of Hexagon support.
- Retrieval, prompt shortening, composite tools and context/history are outside this primary experiment.

## Sequence and gates

1. Export expanded dev (54 cases); smoke-test runner on synthetic inputs without benchmark labels. Verify raw and normalized response paths, non-thinking, full candidates, exact ids and context bounds. Implement negative tests for malformed JSON, duplicate keys (existing JS evaluator uses last-key behavior; reject duplicates in runner and log), extra calls, invalid/missing output, truncation, reasoning output, and hidden-field rejection.
2. Evaluate the selected Qwen3.5-0.8B checkpoint on expanded dev. Other P0 checkpoints are optional separate controls only. Run source_only dev (46 cases) as a separately reported track; compare matched cases when evaluating derived-tool effects. Optional native/constrained variants on dev only. No few-shot examples from evaluation, no teacher exposure. Retain dev scores and all attempted configs, not only best.
3. Assess whether the preselected Qwen3.5-0.8B is suitable for SFT using dev macro positive tool exact match, overall exact match, no-call recall, Korean performance and latency. Report trade-offs and counts; no arbitrary absolute accuracy gate or claimed threshold. Use no-call/invalid/unknown rates to prevent all-no-call selection. Report paired differences by family where feasible; sparse dev does not support strong ranking claims. Freeze candidate, runner and configurations before any test. If testing all P0 models, freeze all configurations first; test cannot alter model choice.
4. Run expanded test (230) and source_only test (216) only for locked configurations. Keep test outputs and labels outside SFT/teacher inputs. Any later tuning requires new independent evaluation families; never reselect on pilot test.
5. Analyze tool vs argument vs no-call vs format failures; report counts by language, partition (join tool-split metadata offline only), domain, profile and no-call reason. Macro tool exact match, positive exact match, false rejection and unavailable/unknown calls are mandatory. Pilot is authored, small and not a final performance claim.
6. Phase 1.5 generates independent label-first training families, with the existing strict schema holdout and no eval paraphrases. No benchmark changes in this milestone.

## Runner I/O and measurements

Existing commands (run from repository root):

```sh
node scripts/phase1_benchmark.mjs --verify
node scripts/verify_phase1_pilot.mjs
node scripts/evaluate_phase1.mjs self-test
node scripts/evaluate_phase1.mjs export expanded dev /tmp/phase1-dev.jsonl
# Future runner writes /tmp/responses.jsonl; one record per id:
# {"id":"opaque-id","response":"raw assistant JSON text"}
node scripts/evaluate_phase1.mjs score expanded dev /tmp/responses.jsonl /tmp/report.json
```

Keep run outputs outside tracked sources by default. Preserve a manifest, raw generations/token ids, strict evaluator inputs, report and per-case timing sidecar. Invalid generations can be represented by an invalid response string in evaluator input; never encode failures as empty calls. Record prompt/candidate count, prompt and generated tokens, stop/finish reason, request error, output bytes, TTFT (first actual generated token, not HTTP header), E2E (through generation completion), decode tokens/sec with definition, peak memory if available, device/backend and cache policy. Warm model load with independent synthetic warmup, synchronize accelerator for timing, exclude model load from per-request measurements. Report p50/p95 and counts, with no latency estimates substituted for observations. Accuracy and latency can use separate fixed measurement passes with same config; disclose discrepancies. Board latency cannot be inferred from GPU measurements.

## Scope of this commit

Selection, protocol and reference runner source only. The existing Phase 1.3 exporter/scorer interface has been inspected; CLI/tests and actual inference have not been executed here. Phase 1.4.2 hardware validation remains pending. This contract does not authorize physical vehicle control or change the benchmark.

## Phase 1.4.2 — Qwen3.5-0.8B reference runner

Owner selected Qwen3.5-0.8B as the primary checkpoint before any model results. The runner is deliberately model-specific, CUDA BF16, greedy, dev-only and text-input-only. The official checkpoint architecture is Qwen3_5ForConditionalGeneration; use the full official model, report loaded parameter groups, and distinguish vision weights from the language path. No vision input or remote code. The default immutable revision is e2ef7817335642e36630277239ea21d48f4e9fb4, whose config is publicly visible at https://huggingface.co/Qwen/Qwen3.5-0.8B/blob/e2ef7817335642e36630277239ea21d48f4e9fb4/config.json . Full snapshot download and template compatibility must be verified by smoke run. The runner checks revision and hashes downloaded files. Any override is a distinct experiment. No inference support for held-out test until a later explicit configuration lock.

On a Linux CUDA host with Python, Node.js 20+, and authenticated access to this private repository, create an environment using a CUDA-compatible PyTorch installation and a Transformers release supporting Qwen3.5 (e.g. 5.20.2, see https://huggingface.co/docs/transformers/v5.20.2/en/model_doc/qwen3_5 ). Do not silently fall back to remote code or another checkpoint. Exact environment is recorded via pip freeze; a fully reproduced validated dependency lock is pending first successful run.

```sh
python3 -m venv ~/venvs/automotive-agent
source ~/venvs/automotive-agent/bin/activate
# Install CUDA-compatible torch for the host using the official PyTorch instructions.
python -m pip install 'transformers==5.20.2' huggingface_hub safetensors
python scripts/run_phase1_qwen35.py self-test
node scripts/phase1_benchmark.mjs --verify
node scripts/verify_phase1_pilot.mjs
node scripts/evaluate_phase1.mjs self-test
python scripts/run_phase1_qwen35.py smoke --out /tmp/qwen35-smoke-v1
python scripts/run_phase1_qwen35.py dev --track expanded --out /tmp/qwen35-expanded-dev-v1
python scripts/run_phase1_qwen35.py dev --track source_only --out /tmp/qwen35-source-dev-v1
```

Each output directory must be new and outside the repository. No automatic retries. Runtime errors mark run failed; partial rows are preserved but not scored. Invalid model outputs, non-JSON, duplicate keys, nonstandard JSON constants and length-cutoff outputs are not repaired; raw decoded text/token IDs are retained and invalid sentinel passed to the frozen scorer. Syntactically valid unknown calls are passed unchanged to the evaluator. Empty no-call is valid only when the model emits the canonical JSON and EOS. Streaming captures actual generated token arrivals with per-token CUDA synchronization; this measures reference-runner overhead, not production throughput. TTFT excludes tokenization and host-to-device prompt transfer. EOS is included in generated token counts and decode rate. No timeout is implemented; external job time limits may terminate incomplete runs. Timing summary includes all completed model outcomes, including invalid format, with counts.

Artifacts: manifest.json (checkpoint hashes, repository revision, dependency versions, generation configuration, model/config, parameter groups, status), pip-freeze.txt, synthetic-prompt.txt, synthetic-smoke.json, prompts.jsonl (exported label-free dev), raw.jsonl, responses.jsonl, report.json, timing-summary.json. Keep private. No test flag by design. Before declaring Phase 1.4.2 complete, run self-test, synthetic smoke and frozen evaluator checks on a compatible host; then execute dev and review failure categories. This source addition is not evidence of passing tests or model performance.
