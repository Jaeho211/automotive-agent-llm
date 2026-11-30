# Research target — Autonomous Vehicle Voice Agent

## Target vehicle and user

The target is an autonomous-driving-capable vehicle, not a vehicle limited to lane keeping, adaptive cruise or other driver-assistance functions. The model is an occupant-facing, non-thinking sub-1B on-device voice interface. It translates natural-language requests into structured cabin, driving maneuver, and trip/mission requests. It is not a driving policy, trajectory generator or safety controller.

Use a highly automated (L4-style within an explicitly defined ODD) vehicle as the motivating research scenario; this is a design assumption, not a claim of SAE L4 certification or availability. Actual supported automation level, ODD, vehicle state, system permission and fallback responsibility are specified separately per deployment. Do not assume an occupant is the driver or is available to take over.

## Functional scope

Cabin comfort, body, lights, status, energy, infotainment and communication remain in scope. Autonomous driving scope includes speed preference changes (speed up/slow down/absolute preference), lane change requests, current-lane preference, pull-over, ordinary stopping and resuming where supported, destination and route changes, and parking mission requests. Separate emergency intervention and operational mode transitions from ordinary requests; those are safety-system-owned and require separate review. These are target capabilities, not claims that each is already implemented or supported.

## Separation of responsibilities

The LLM emits a high-level structured request, not steering angle, throttle, brake or trajectory commands. A separate deterministic request gateway checks capability, authorization, state, ODD and policy; the autonomous planner and safety systems own feasibility, final trajectory, actuation and rejection. A valid schema or planner acknowledgment is not maneuver completion. Never promise movement or safety on the basis of model output.

Phase 1 evaluates single-turn, zero-or-one request recognition and arguments under synthetic profiles. No live actuation, real road evaluation, state-dependent planning or automatic actuation is included. Later phases model planner responses, state, clarification and multi-turn/multi-step behavior in simulation. Keep the original 91 cabin/property tool baseline intact until a reviewed autonomous-driving extension is frozen. The benchmark must then cover both domains and distinguish recognition from execution.

## Current extension

Catalog v0.1.0 is the frozen baseline. Autonomous-driving declarations are collected in catalog draft v0.2.0 at 00492ec2393ea386fe0cbd7d10bd16ad09ab1cb7; no release tag yet. Apollo and Autoware are independent reference platforms, not interoperable runtime components. See [candidate review](../selection/autonomous-driving/candidates.json). Phase 1.1/1.2 extension is gated on source evidence, semantics and synthetic profiles. Phase 1.3 benchmark and dataset generation remain blocked until the expanded scope is frozen.
