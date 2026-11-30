# Phase 1.1 selection review

## Decision rules

Primary scope: AAOS properties with a shared AIDL/Java numeric ID, not quarantined, not deprecated, with resolved Java permission evidence and a compatible access mode. An explicit allowlist determines user-facing absolute reads/writes. All operations remain simulation-only. This is a research-policy decision, not an inference of actual vehicle availability.

The 281 source property records are completely accounted for by property-review.json. Non-selected records may be relevant in later phases; their reason codes indicate the first matching exclusion/defer rule, not every possible reason. The source count is not a tool count. Property read and write directions are counted separately.

Audio is a separate extension candidate set. System API permissions, exact source parameter meanings, flags, audio group and zone mappings must be validated before inclusion. Other service, Bluetooth and Framework surfaces are deferred as a whole, not claimed as exhaustively classified. VSS remains reference-only.

## Verification

In-session structural validation against the pinned catalog returned 58 selected properties and 91 operations, with all 281 property IDs accounted for and all four audio signatures matched. The verifier rejected eight intentionally corrupted copies (missing coverage, duplicate operation, source value mismatch, eligibility mismatch, live execution, audio signature mismatch, summary mismatch, manifest hash mismatch). Connector-returned blob IDs matched all four pinned artifacts. The standalone verifier additionally computes byte-level Git blob SHA-1 and SHA-256; run it locally with both repositories checked out. No standalone CLI run or CI completion was observed.

## Exit and handoff

Phase 1.1 candidate list is ready for Phase 1.2 schema/profile design. Do not treat the 91 operations as executable tools or measured training performance. No schema, dataset, model training, or real vehicle execution was created. Research assumptions may be revised by later evaluation; retain the source lock and review history.
