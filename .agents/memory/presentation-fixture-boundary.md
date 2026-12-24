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

Offline fixtures must retain theme/root CSS declarations while excluding remote
font imports. Treat an import as a complete CSS statement: Google Fonts URLs can
contain semicolons, so deleting only through the first semicolon can corrupt the
following rules. Enlarge dynamically mounted menus and tooltips too.

**Why:** A synthetic layout can appear to fit while using the wrong fallback font
or leaving newly opened overlays at normal text size.

**How to apply:** Inspect representative computed typography, preserve the real
CSS tokens, state when external fonts were unavailable, and include open-overlay
text in any enlarged-text presentation claim.

Check height allocation on both sides of responsive shell breakpoints, with
inspectors expanded and feedback visible, not just the default desktop state.

**Why:** A height-fitted preview could pass desktop overflow checks while its
narrow-screen shell stopped constraining the workspace; fixing that exposed
an inspector that could consume the entire document area.

**How to apply:** Assert both no outer overflow and a positive usable document
area with visible navigation. Overflow absence alone can conceal a collapsed
preview. Keep authenticated-runtime claims separate from synthetic shell checks.

A synthetic signed-in fixture must also answer the public portal-hostname lookup;
otherwise every route stops at "Portal could not be determined".
