# Automotive Agent LLM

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
