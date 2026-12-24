---
name: Fixed overlay containment
description: Why in-page popups can dim only part of the screen, and how to avoid it in workspaces with frosted cards and entrance animations.
---
A `position: fixed` overlay is confined to any ancestor with a transform or backdrop-filter. An entrance animation with fill mode `both`/`forwards` keeps that transform after it ends, even when the end value is `none`.

**Why:** Doctor popups dimmed only the page block or a frosted card instead of the window.

**How to apply:** Fill entrance animations `backwards` only, and portal overlays opened from inside frosted cards to the themed workspace root (not `document.body`, which drops theme scope).
