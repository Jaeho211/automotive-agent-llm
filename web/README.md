# Automotive Agent Lab — research dashboard

The project owner requested a web page showing how training data is composed. This initial dashboard reads actual checked-in registry, property review, capability schemas and pilot aggregate summary. There is no SFT corpus or measured model report in the repository at this revision. The training generation flow is explicitly planned, not completed.

## Run

From the repository root, with Node.js 20+:

```sh
node web/build.mjs
# Open web/dist/index.html directly in a browser.
# Or, for local HTTP only:
python3 -m http.server 8080 --bind 127.0.0.1 --directory web/dist
```

Then open http://127.0.0.1:8080/ if using the server. No npm install, external assets, backend, or network service is required. The output is one self-contained HTML file and is gitignored. Rebuild after research artifacts change. The dashboard can be opened locally or published via the GitHub Pages workflow. The published artifact contains the registry, schemas and aggregate pilot statistics, not evaluation examples or labels. The now-public source repository itself contains existing pilot cases and labels; this pilot is exposed, so reserve a fresh private holdout for final evaluation. Full registry schemas, including held-out definitions, are visible to research reviewers; **never use this dashboard or its build output as teacher/SFT input**.

## Views

- Overview: selected track, tool holdout and capability profiles.
- API Catalog: 281 actual reviewed AAOS properties, decisions, selected operation details and pinned catalog revision. This is not the entire upstream catalog.
- Tool Registry: all actual 99 tools, source/derived distinction, group, split, available profiles and exact profile schemas.
- Data Pipeline: proposed label-first generation and one clearly marked illustrative sample using an actual seen tool schema.
- Dataset Explorer: local JSONL preview with language, tool, domain, type, profile and search; inspect label and schema. No generated SFT samples committed yet.
- Dataset Analytics: aggregate-only pilot statistics and imported training preview counts, target coverage and repeated normalized utterance count.
- Evaluation: baseline protocol and explicit not-measured status.

## Local training preview adapter

Import only independently generated training JSONL, never evaluator exports or held-out benchmark cases. Expected fields: id (unique string), optional family_id, utterance, language (ko/en), profile, tool_calls (zero or one canonical call with name and arguments). Example:

```json
{"id":"example-001","family_id":"example-family","utterance":"운전석 온도를 23도로 맞춰줘.","language":"ko","profile":"synthetic_phev_v1","tool_calls":[{"name":"set_hvac_temperature_set","arguments":{"area":"ROW_1_LEFT","value":23}}]}
```

This is an illustrative adapter, not an existing SFT dataset schema. Import is limited to 25 MiB; file data stays in browser memory, not sent or persisted. The preview validates shape, ID uniqueness, seen positive target and profile availability only. It is not a training validation gate: duplicate JSON keys, argument constraints, actual candidate lists, teacher provenance and semantic/evaluation leakage need independent validation by the future generator. The web build does not read pilot-cases.jsonl, pilot-families.json, raw generations, reports with detail, or any evaluation utterance/label. Pilot summary is aggregate only. No automatic access to local SFT files.

## Implementation

Dependency-free static HTML/CSS/JavaScript, with a Node.js generator. This is a deliberate simpler alternative to React/Vite for the first local artifact; no API server. The generator joins registry and split rows, checks profile availability and aggregate counts, and embeds only allowed fields. No physical vehicle operation is configured. Data extraction was exercised in-session against actual repository JSON; local Node build, browser rendering and end-to-end interaction have not been executed here.

## GitHub Pages

In Settings → Pages → Build and deployment, select **GitHub Actions** as the source. Run the **Deploy research dashboard** workflow from Actions (main), or push a commit to main. The workflow builds and checks the static artifact and publishes only `web/dist`. Expected project URL: https://jaeho211.github.io/automotive-agent-llm/ . Deployment success must be confirmed in Actions. Do not upload confidential training records to the public repository. The dashboard is not a source for teacher prompts or training data; it includes held-out tool definitions.

Phase 1.5.1 Data Pipeline now shows the owner-approved dataset composition and proposed tier counts derived from the seen-tool count and training policy. No samples are embedded. See ../training/phase1.5/README.md for the generation and validation specification.

The Data Pipeline also shows Phase 1.5.2 positive planner aggregate verification results. Planned labels are not accepted SFT examples. No teacher packets, per-slot labels or raw training records are embedded.

Phase 1.5.3 uses direct research assistant generation rather than a separate manual teacher chat. Data Pipeline displays aggregate raw slot progress and provisional review counts only. No raw utterances, packets or gold labels from the generated batches are embedded. No final accepted SFT samples yet.

Data Pipeline now shows the negative plan allocation and raw structural validation counts from the aggregate verification summary; no negative utterances or final accepted examples are embedded.

## H200 handover dashboard update

Overview now presents the completed provisional English pilot and H200 handover status. Review counts are derived from all four positive and one negative ledgers, cross-checked against the combined revision validator. Only counts and reason categories are embedded; never IDs, review text, raw utterances or labels. Dataset Explorer accepts the local exporter audit.jsonl, not candidate.jsonl; preview remains unvalidated and in browser memory. Evaluation lists paired automotive dev and IFEval metrics with no invented scores. The H200 tab links the handover, OMP prompt and independent review procedure, separating implemented code from unexecuted GPU and approval gates. CI builds the static page; real browser interaction is still unverified here.

## Public artifact verification

Both Phase 1 CI and Pages deployment run `node web/verify-public.mjs` after the build. It checks the structural-candidate status, empty public training samples, aggregate review counts, unmeasured evaluation status and absence of row-level training fields. A build passing without this verification is not sufficient for deployment.
