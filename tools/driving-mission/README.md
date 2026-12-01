# Driving mission extension — initial single-turn schema contract

Target: autonomous vehicle occupant interface. Adds five schemas to the unchanged 94-tool baseline: two source-backed request subsets and three derived research requests. Registry universe 99 (95 source-backed, 4 derived). Not all tools are exposed in a single profile.

- request_ad_lane_follow: selected Apollo LaneFollowCommand fields end_pose and optional way_point. Synthetic coordinate pairs only; no inferred coordinates, heading, speed, blacklist or start pose. New route only; active-trip replacement is not established.
- request_ad_valet_parking: Apollo ValetParkingCommand parking_spot_id, restricted to fictional IDs; no actual parking availability.
- request_ad_destination: SET_DESTINATION or CHANGE_DESTINATION, place text and optional explicitly named waypoints; no geocoding. 
- request_ad_find_parking: suitable space request, optionally near explicitly named place; no spot selection or parking execution.
- request_ad_trip_control: ordinary PAUSE_AT_SAFE_PLACE or RESUME_EXISTING_TRIP, conditioned on the static profile. Not emergency STOP, CLEAR_PLANNING or AcceptStart. 

Source: catalog draft revision eb09ed45d808aa3e3c9a6255cc02d2ea23f133b6. Apollo v10.0.0 processors/config verified statically; no actual map, runtime or route replacement validation. Autoware AcceptStart requires STARTING, not arbitrary resume. The fictional map fixture, max 2 waypoints, text length and parking IDs are authored synthetic constraints. Raw and derived requests are intentionally distinguishable: explicit known coordinates/spot IDs versus unresolved natural language. No implicit conversion, geocoding, planner execution, safety decisions, or motion.

Profile counts: {"mission_parked_v1":{"available":95,"source_only":93,"mission":4,"unavailable":4},"mission_active_v1":{"available":92,"source_only":88,"mission":4,"unavailable":7},"mission_restricted_v1":{"available":89,"source_only":86,"mission":2,"unavailable":10},"mission_paused_v1":{"available":87,"source_only":85,"mission":2,"unavailable":12}}. No-active-trip, active, restricted and paused profiles. Paused inherits active cabin restrictions and removes prior AD maneuver/speed tools; it is not equivalent to parked. Mission active/restricted only accepts destination changes, not a new raw route. Profiles represent abstract availability, not actual safe maneuver conditions.

Run `node scripts/build_mission_tools.mjs --verify`. In-session tests: 16 positive and 29 negative cases, plus profile accounting/isolation. CI performs deterministic regeneration and the same tests. Nested oneOf/const/array schemas need decoding-backend compatibility testing in Phase 1.3/1.4. No training data or actual vehicle operation.

Phase 1.3: separate source-only versus derived-inclusive benchmark tracks. Group mission tool families and scenario paraphrases; preserve distinction between missing tool, invalid arguments, unresolved request and OOS. A valid request is not a successful trip, parking maneuver or safe movement. Media/communication and navigation search/ETA remain outside this initial scope.
