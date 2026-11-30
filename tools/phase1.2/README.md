# Phase 1.2 tool contract

The registry has one entry per Phase 1.1 operation and the two profile exports provide OpenAI-style function definitions. Names and descriptions are stable; profile-specific arguments contain supported area/value constraints. The available list is filtered by the profile, rather than giving the model access to every unavailable function. Each tool has exactly one raw numeric property ID and one read/write direction.

`resolveCall(output, name, args, validateCall)` validates and produces a **simulated binding record**, not a live call. For example, `set_hvac_temperature_set({area:"ROW_1_LEFT",value:22.5})` resolves to property ID 358614275, area ID 1, value 22.5. For `set_hvac_dual_on`, the only available combined front-seat area maps to 5. No implicit multi-area fan-out is allowed.

Both profile policies and all values/ranges/area subsets are synthetic decisions. The selected feature flags are conditional; the synthetic PHEV profile assumes them enabled and the restricted ICE profile disables them. Unknown OEM constraints and runtime authorization remain unknown. Property descriptions and enum members are derived from the locked source, while clarifying English descriptions are authored. Read-result serialization and ECU side effects are outside this phase. Both profiles assume parked and initially powered-on HVAC; no stateful execution is provided.

The in-session checks regenerated all eight output files by JSON content and tested every available tool in both profiles (150 positives), 663 rejected invalid/unavailable calls and 1,021 assertions. The standalone tests reproduce the same exercise. See root README for commands and scope.

Phase 1.3 must prevent train/test leakage: group read/write tools of the same property and consider related property families when defining held-out tools. A known tool absent from the candidate list is distinct from an out-of-domain utterance; restricted profiles create controlled unavailable and invalid-argument examples. Do not use the profile identity alone as a shortcut label. Do not begin dataset generation before the benchmark split is locked.
