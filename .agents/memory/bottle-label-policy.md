---
name: Bottle label policy
description: Approved live bottle-label cardinality, quantity meaning and evidence boundaries.
---

Each saved Immunotherapy suborder gets exactly three labels numbered VIAL 1–3.
All three list only that suborder's saved allergen names and the sum of its saved
allergen extract quantities in ml. Never use dilution, extract-plus-dilution,
parent-order totals, reference example amounts or invented vial dose differences.
This is display aggregation, not a formulation or clinical rule.

**Why:** The user explicitly specified these meanings for the updated Aller'gone
reference and retained live bottle labels.

Pack complete three-vial groups together on a sheet wherever space permits,
adding pages only when the next group cannot fit. This supersedes one sheet
per suborder. Preserve the existing physical label size and artwork rather
than shrinking them just to force more labels onto the paper.

**Why:** The user asked for labels for all three bottles to share one page if
there is space, then clarified “wtever can fit.” Keeping the physical size is
the implementation decision to avoid an unrequested print-size redesign.

**How to apply:** Keep each SUB's VIAL 1–3 intact, preserve its saved data, and
use an explicit new renderer revision and authorized saved-PDF rebuild.

Within each SUB, place VIAL 1, VIAL 2 and VIAL 3 one below another, not in the
earlier two-column/L-shaped arrangement.

**Why:** The user explicitly requested “all 3 labels one below other.”

**How to apply:** Preserve the original colour, size and contents of each panel
while stacking the three vial panels vertically and keeping the group intact.

Bottle labels may use the same private document API/lifecycle as box labels;
they must extend it rather than introduce a competing worker or storage system.
Approval into In process is the generation trigger, not Confirmed placement.
Settings preferences remain independent preview choices, not generation actions.

**Why:** The user expressly permitted the box-label API and required shared
retained background generation without implicit generation on viewing/retrieval.

Blank manufacture/expiry fields are not permission to infer finished-product
dates from browser time, placement dates or ingredient expiry. Required missing
evidence must fail clearly; genuinely optional unavailable fields remain blank.

**Why:** The user excluded new manufacturing, expiry and clinical rules.

**How to apply:** Retain historical saved inputs and the supplied static
branding/wording. Do not expand this approval to historical backfills, new
clinical values, other documents, provider migration or automatic activation.

Discoverability approval for **Generate bottle labels** does not resolve the
separate schema activation or recovery approval, even for the specifically
requested historical order. Do not treat a visible button or a source-only
handoff as evidence that a retained PDF was generated.

**Why:** The user explicitly restricted the button change to source/diff work,
with no regression/release checks, builds, typechecks, completion-validation
commands, screenshots, workflow starts, service restarts or startup migrations.
Activation/recovery approval remains outstanding.

**How to apply:** Keep button work separate from operational activation and
generation; any later runtime verification needs its own authorized scope.
