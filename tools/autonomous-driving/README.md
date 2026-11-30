# Initial autonomous driving request extension

Preserve the existing 91 AAOS tools. Add two source-backed request schemas and one explicitly derived simulation request. The source-only experiment has 93 tools in the registry universe; the expanded universe has 94. These counts are not the number exposed by each profile. No planner connection, actuation, safety policy, or actual vehicle/simulator movement is implemented.

- request_ad_maneuver: Apollo v10.0.0 ActionCommand, with four selected enum values. No completion claim.
- request_ad_speed_command: Apollo SpeedCommand, only selected factor and restore variants, mutually exclusive. Factor subset is synthetic. Raw numeric target_speed binding is deferred: its field unit and deployed endpoint have not been established.
- request_ad_speed_preference: derived occupant preference, direction FASTER/SLOWER or absolute preferred km/h. Not an upstream message or a raw API. No conversion to actuator or planner commands. Do not invent a number for an unquantified direction request.

Apollo's additional SpeedCommand-consuming traffic rule is from a separately pinned development revision, not v10.0.0. Autoware external velocity limit is a cap, not guaranteed speed. Source lock: 839f9d408b8c2f35c64ade566089c516289f0001 (catalog v0.2.0 draft). Standard JSON Schema oneOf expresses exclusive variants; constrained decoding compatibility is not yet measured. Source-only exports omit the derived preference so that the initial 1:1 experiment remains separable.

Profiles and bounds are synthetic, not a certified SAE level, real ODD or legal speed limit. The parked-only cabin write policy removes six writes while active. Restricted AD profile excludes lane changes and raw speed command; absolute preference maximum is 60 km/h rather than 100. Parked profile retains all 91 cabin tools and no AD requests. These are availability experiments, not a real-world safety guarantee. Normal stop/resume, mission routing, parking and emergency/mode transitions remain deferred pending source/semantic review.

Run `node scripts/build_ad_tools.mjs --verify` to regenerate all outputs and execute positive/negative cases. In-session checks: 17 positive, 28 negative; profile accounting, parked-only policy and source-only isolation passed. CI added; standalone CI outcome must be checked separately. No training examples created.
