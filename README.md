# Automotive Agent LLM

**Current entrypoint (Phase 1 English pilot):** [H200 environment setup](docs/h200-environment.md) · [H200 handover](docs/h200-handover.md) · [Docker / Enroot build](docs/h200-training-image.md) · [Trackio monitoring](docs/h200-trackio-dashboard.md) · [OMP goal](docs/h200-omp-goal.md) · [training protocol](training/phase1.6/README.md). Combined 1,035-row provisional candidate completed; independent approval and H200 validation pending. Historical sections below retain earlier research decisions.

Research on single-turn tool calling for a non-thinking, sub-1B automotive voice agent. See [AGENTS.md](AGENTS.md) for scope and engineering rules.

## Phase 1.1 — initial API selection

The initial primary experiment uses AAOS property operations only. **58 distinct properties yield 91 single-call operations (58 read, 33 write)**. Each property/direction pair maps to one raw tool in Phase 1.2. No generic property catch-all or composite tool is selected.

Source: private [automotive-api-catalog v0.1.0](https://github.com/Jaeho211/automotive-api-catalog/tree/v0.1.0), commit `cd10ce47d4b7ec0f1d870fcea20987893901106e`. See [source lock](sources/catalog-lock.json).

| Domain | Operations |
|---|---:|
| Climate | 32 |
| Seat comfort | 4 |
| Body | 15 |
| Lighting | 12 |
| Energy / charging | 10 |
| Vehicle status | 6 |
| Settings | 12 |
| Total | 91 |

The selection accounts for all 281 property records: 58 selected, 208 deferred, 15 excluded. Reasons are explicit per property, including source conflict, deprecated declarations, scope, safety/context, and evidence gaps. Four exact system audio method overloads are extension candidates only; Bluetooth and other Car Service methods were not individually exhaustively reviewed. VSS signals are not callable APIs.

### Artifacts

- [Operations](selection/phase1.1/operations.json): source-backed research operation records, not tool schemas.
- [Full property review](selection/phase1.1/property-review.json): all 281 properties with dispositions.
- [Selection policy](selection/phase1.1/policy.json): explicit inclusion groups and scope constraints.
- [Audio extension](selection/phase1.1/audio-extension.json): four deferred audio candidates.
- [Summary](selection/phase1.1/summary.json): exact counts.
- [Verifier](scripts/verify_phase1_selection.mjs): checks source hashes, full inventory coverage, decisions, access modes, source metadata, quarantines, simulation scope, signatures and summary. Includes eight negative cases.

### Verify locally

Both repositories are private; authenticate with GitHub first. From a parent directory:

```bash
git clone https://github.com/Jaeho211/automotive-api-catalog.git
git -C automotive-api-catalog checkout --detach cd10ce47d4b7ec0f1d870fcea20987893901106e
git clone https://github.com/Jaeho211/automotive-agent-llm.git
cd automotive-agent-llm
node scripts/verify_phase1_selection.mjs ../automotive-api-catalog
```

No npm dependencies; Node.js 20+ recommended. The source commit and Git blob IDs are pinned. Verify source bytes locally against the lock and catalog manifest. The selection and eight negative cases were also validated against the actual pinned catalog content in-session. Local CLI/CI execution is not claimed.

### Research boundaries and next phase

Phase 1.1 defines the initial **research candidate scope**, not deployed vehicle capabilities or an approved control list. All operations are simulation-only and require explicit capability profiles. Eight selected properties are feature-flagged; treat them as conditional rather than generally available. Body writes require a simulated parked profile. No ADAS/safety-critical driving control, live execution, implicit relative adjustment, multi-call calculation, dialogue history or result reasoning is included. Battery level is raw Wh; percentage calculation is not a single property read. Parameter units, enum subsets, concrete ranges, supported areas, actual access and permissions must be defined and validated in Phase 1.2. No fabricated defaults or unsupported functions.

Phase 1.2: freeze one function schema per selected read/write operation, document synthetic capability profiles and constraints, and decide whether a separate audio extension is necessary. Phase 1.3: define seen/held-out tool and OOS/unavailable benchmark splits before label-first generation. Group closely related operations and paraphrase families to prevent leakage. Model training has not started.

## Phase 1.2 — tool schemas and synthetic profiles

91 one-to-one raw-operation tools are defined (58 reads, 33 writes). The schema names use `get_<property>` and `set_<property>`. No composite operations or runtime adapter is provided. Scoped reads require an explicit area; scoped writes require area and value; global reads have no arguments. All parameters are required and additional properties are forbidden. Enum names are readable strings with explicit mappings to source numeric values. Area labels similarly map to exactly one raw Area ID, including explicitly defined combined bitmasks.

| Synthetic profile | Read | Write | Total | Unavailable |
|---|---:|---:|---:|---:|
| synthetic_phev_v1 | 58 | 33 | 91 | 0 |
| synthetic_ice_restricted_v1 | 39 | 20 | 59 | 32 |

These are **research assumptions**, not OEM capability data. The restricted profile disables EV-specific and selected feature-flagged properties, makes some body/light writes read-only, and reduces temperature, fan and enum choices. The primary profile assumes its selected flags enabled. Both are parked simulation scenarios with fixed capability snapshots. No live actuation, actual permission grant, dynamic state transition or ECU side-effect modeling is implied.

- [Registry](tools/phase1.2/registry.json): all 91 operation identities.
- [Profile policy](tools/phase1.2/profile-policy.json): explicit synthetic area and value decisions.
- [PHEV tools](tools/phase1.2/exports/synthetic_phev_v1.tools.json) and [bindings](tools/phase1.2/exports/synthetic_phev_v1.bindings.json).
- [Restricted ICE tools](tools/phase1.2/exports/synthetic_ice_restricted_v1.tools.json) and [bindings](tools/phase1.2/exports/synthetic_ice_restricted_v1.bindings.json).
- [Source evidence](tools/phase1.2/source-evidence.json): relevant property and enum evidence extracted from the immutable catalog; original Git blob and SHA-256 hashes are pinned.
- [Verification](tools/phase1.2/verification.json): observed in-session test results.

### Reproduce and verify

```bash
node scripts/build_phase1_tools.mjs --verify
node --test tests/phase1_tools.test.mjs
# With the private catalog checked out at the pinned commit:
node scripts/verify_phase1_selection.mjs ../automotive-api-catalog
node scripts/build_phase1_tools.mjs ../automotive-api-catalog --verify
```

The first two commands require only this repository. The last two additionally verify the upstream source bytes. CI runs offline regeneration and binding/schema tests against the committed evidence; it does not assume cross-private-repository credentials. The source excerpt must be rechecked against the full upstream bytes before changing the evidence lock.

### Important semantic distinctions

EV_BATTERY_LEVEL is Wh, not percentage; a percentage query requiring a second property is outside the primary task scope. WINDOW_POS is raw position units, with a synthetic 0–100 range, not a standard AAOS percent. HVAC_DUAL_ON synchronizes temperature zones when true and uses a combined seat mask. HVAC temperature setpoints use Celsius regardless of display units. Light switch position and actual light state are separate properties. Seat ventilation is distinct from seat heating/cooling. Profile validation rejects values not supported by the synthetic profile, including off-grid temperature values instead of simulating ECU rounding.

The tool schemas are English-language schema-in-prompt (SIP) artifacts suitable for subsequent Korean/English utterance generation. No special tokens, training samples, benchmark split or SFT has been implemented yet. Audio remains an extension candidate, not part of the 91-tool primary experiment. Phase 1.3 will freeze the seen/held-out property groups and OOS/unavailable evaluation design, including independent utterance families and dynamic candidate-list masking.

## Target expansion: autonomous driving vehicles

The target is no longer an ADAS-only vehicle. See [research target](docs/research-target.md). The original 91-tool baseline remains unchanged; autonomous-driving requests are a distinct extension before Phase 1.3. The [candidate review](selection/autonomous-driving/candidates.json) pins a draft catalog revision and accounts for all selected source declarations and ActionCommand enum members. It is not an active tool registry. Speed and mission requests still require source binding and semantic review; no actuation or training has begun.

## Initial AD schema extension

94 tools in the registry universe: 91 unchanged AAOS tools, 2 source-backed AD requests and 1 derived speed preference. Source-only universe: 93. [AD contract](tools/autonomous-driving/README.md), [registry](tools/autonomous-driving/registry.json), [summary](tools/autonomous-driving/summary.json). Run `node scripts/build_ad_tools.mjs --verify`. Profile exports filter unavailable tools and parked-only writes. All AD requests are inert schema-classification records. No live execution or planner acceptance; routing, parking, normal stop/resume remain deferred.

## Driving mission schema extension

99 tools in the registry universe (95 source-backed, 4 derived). The 94-tool baseline is unchanged. Five mission tools cover explicit synthetic map pose/parking ID requests and derived named destination, parking assistance and ordinary trip pause/resume requests. See [mission contract](tools/driving-mission/README.md), [registry](tools/driving-mission/registry.json), [summary](tools/driving-mission/summary.json). Run `node scripts/build_mission_tools.mjs --verify`. No actual route, parking, geocoding or planner execution. Phase 1.3 benchmark design is the next milestone; infotainment and communication are not yet included.

## Phase 1.3 benchmark design

[Benchmark contract](benchmarks/phase1.3/README.md): 99 tools in 29 semantic families, 69 seen / 11 dev-unseen / 19 test-unseen, separate source-only and expanded tracks. 284 bilingual pilot cases (130 families) cover all tools and controlled refusal/availability cases. Strict evaluator and candidate-list generator are included. Run `node scripts/phase1_benchmark.mjs --verify`, `node scripts/verify_phase1_pilot.mjs`, and `node scripts/evaluate_phase1.mjs self-test`. No model results or training dataset yet. Phase 1.4 is baseline model evaluation.

## Phase 1.4 — pretrained baseline

The owner selected Qwen3.5-0.8B as the primary model before benchmark inference. [Protocol and reference runner instructions](benchmarks/phase1.4/README.md). [Runner](scripts/run_phase1_qwen35.py) supports synthetic smoke and dev evaluation only. Source authored; local self-test, CUDA BF16 smoke and actual dev results pending. Existing Phase 1.3 benchmark and scorer are unchanged.

## Research dashboard

[Automotive Agent Lab](web/README.md) is a static dashboard for source selection, registry, profile schemas, planned data generation and aggregate pilot analytics. Build with `node web/build.mjs` and open `web/dist/index.html`. SFT data and measured model results are not yet present. The GitHub Pages workflow publishes only the generated static dashboard: https://jaeho211.github.io/automotive-agent-llm/ (once Pages is enabled). Never feed dashboard content into SFT/teacher prompts. The public repository itself contains the existing pilot cases and labels; treat that pilot as publicly exposed and reserve a new private holdout for final evaluation.

## Phase 1.5.1 — SFT dataset specification

[Dataset specification](training/phase1.5/README.md), [machine-readable policy](training/phase1.5/policy.json), and [ChatGPT UI teacher template](training/phase1.5/teacher-prompt.md). Owner selected 50:50 Korean/English, four natural speech styles, uniform seen-tool positives and direct research assistant generation (v1.1 supersedes manual teacher). Proposed pilot/main sizes are 2,070/8,280 (20% no-call). Specification and raw pilot generation; no finalized SFT corpus. Phase 1.5.2 implements label-first planner; GPU baseline remains pending.

### Phase 1.5.2 — Positive label and argument planner

[Planner](scripts/plan_phase1_training.mjs), [verification summary](training/phase1.5/planner-verification.json). Generate 1,656 pilot or 6,624 main positive slots with exact per-tool/language/style allocation and coverage-aware schema sampling. Plans and teacher packets are written outside the repository. Negative planning and final validated utterances remain pending. See the Phase 1.5 specification for commands and limitations.

### Phase 1.5.3 — Direct generation

The research assistant now generates utterances directly; the separate ChatGPT teacher chat is canceled. Two disjoint raw positive batches total 64 slots. [Stress test review](training/phase1.5/teacher_responses/reviews/positive-stress-0001.json) records structural checks and provisional self-review. Independent review and final leakage checks remain pending.

### Phase 1.5.4–1.5.5 — Negative planning and structural validation

[Validator and negative planner](scripts/validate_phase1_training.mjs), [verification summary](training/phase1.5/negative-verification.json). 414 pilot and 1,656 main no-call slots, with exact language balance. Strict raw JSONL ingestion checks IDs, normalized duplicates, language heuristic, fixed gold schemas, availability and seen-only candidate lists. Existing 64 positive responses passed structural checks in-session; no final accepted corpus or negative utterances yet. See the dataset specification for limitations and commands.
