---
name: Presentation fixture boundary
description: Keep isolated layout evidence distinct from backend authentication and DNS evidence.
---

For presentation-only cross-browser work, a frontend-only synthetic session
fixture is acceptable when an unrelated coordinated-schema guard blocks the
backend fixture. Exercise the real client boundary and rendered components;
intercept all API requests and deny unknown endpoints and DNS mutations.

**Why:** Layout verification otherwise required expanding a typography task
into schema-release maintenance. Changing or bypassing that guard would exceed
the presentation scope.

**How to apply:** Explicitly report the evidence as synthetic presentation
testing, never as verified server authorization, persistence or live DNS
behavior. Keep backend functional suites and their existing guards intact.

Check the rendered content width as well as the viewport width. Reproduce the
real portal's shell modifiers and main container before claiming desktop or
tablet layout evidence.

**Why:** An isolated MR fixture inherited an Admin sidebar grid; its nominal
desktop viewport rendered a narrow first-column surface while overflow checks
still passed. The viewport alone did not establish desktop coverage.

**How to apply:** Inspect at least one wide screenshot and measure the changed
surface's bounds. When doubling text, capture all original computed sizes before
applying changes so inherited scaling cannot compound down the element tree.
