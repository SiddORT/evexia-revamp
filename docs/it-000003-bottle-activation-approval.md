# Main-workspace approval request: IT-000003 bottle labels

## Status

The user explicitly selected **Hand off source only**, changing this task's
completion scope to source preparation. This authorizes the source handoff,
not schema activation, treating the fork as the original workspace, or
claiming the PDF exists. Activation remains paused.

Source support is prepared. Actual generation and signed-in PDF access are
not yet confirmed. See `docs/immunotherapy-bottle-labels.md` for inspection
evidence, source changes, activation procedure and limitations.

The subsequent **Generate bottle labels** button update is source-only
discoverability work. It shows a disabled control when schema or other
prerequisites block preparation and uses only existing server-permitted
per-order operations when enabled. It grants no activation/recovery approval,
performs no generation and supplies no new runtime or retained-PDF evidence.
The activation blocker and all restrictions in this handoff remain outstanding.

## Original-workspace findings forwarded by the user

The original-workspace operator reported a completed read-only review:

- The workspace ID/hostname matched the original preview.
- The configured application connection reached `heliumdb`, database OID
  `16384`, at revision `0124_it_order_documents`; kind columns were absent.
- Exact IT-000003 was In process, version 3, with saved approval.
- Its single saved attachment had a matching clean, verified, finalized
  order-owned copy; the ownership guards were enabled.
- Its encrypted saved snapshot decrypted and contained a batch, three SUBs,
  saved allergen names and positive extract quantities sufficient for nine
  labels. The operator did not claim PDF rendering was verified.
- The existing box state was ready and pointed to an active object. The
  operator did not download the prescription or claim verified PDF bytes.
- The source in the main workspace still excluded the exact order from
  bottle eligibility; the prepared source and this handoff were not there.
- No current target-bound backup, successful restoration evidence or
  independent key-recovery/custody evidence was established.

This is a user-forwarded operator report, not a fresh observation from this
execution workspace and not activation approval. Database name/OID and
successful decryption alone do not resolve target/recovery authorization.

### Source-transfer blocker

Files in this task's isolated workspace are not available in the main
workspace until its changes are applied there. Do not ask the operator to
read these paths as if they already exist in the main workspace.

The user approved the source-only completion scope. Actual activation,
generation and signed-in PDF access remain incomplete and are deferred to
separate original-workspace work. Any later merge must preserve the prohibition on automatic checks,
ordinary startup migrations and unrelated worker activation. No source-only
handoff or merge is authorization to apply the prepared SQL.

## Request for the main-workspace operator

Review the development database serving the original EVEXIA preview and the
recovery evidence for the narrowly scoped bottle-label extension. Do not
execute changes during this approval review.

Only this exact saved identity is requested:

- Order number: **IT-000003**.
- Immutable order UUID: `60aef5ec-04b1-46c7-a724-5f926e47eeaf`.
- Not an alias, padded equivalent or renamed version of IT-0003.

The execution-workspace inspection found the box-only revision
`0124_it_order_documents`, saved approval, finalized clean order-owned
prescriptions and three valid SUBs. These facts must be freshly confirmed
against the independently identified original target; a fork's findings are
not proof of the main workspace's current state.

## Evidence required before requesting execution approval

- Identify the original workspace and preview, the API actually serving it,
  and the independently reviewed server/network route and database identity.
  Compare the database name, cluster identity and database OID with the
  reviewed binding. Do not derive confirmation from the same connection being
  approved or substitute copied fork configuration.
- Identify a private, verified recovery archive for that exact database,
  successful restoration evidence, and independent encryption-key recovery
  evidence. Do not post archives, credentials, keys, private object URLs or
  business snapshots in chat or Git.
- Confirm the actual revision, document constraints, exact saved order,
  unchanged approval/prescription prerequisites, and absence of outstanding
  label leases or unknown write outcomes.
- Review only `scripts/enable-requested-it-bottle-labels.sql` and the changed
  shared document service. Do not approve the broader staged migration path
  or advance the development target merely to enable this document.

If any evidence is missing, return the precise missing prerequisite and leave
activation paused. Existing backup/key configuration alone is insufficient.

## Separate execution approval to obtain after that review

Ask the user to approve these bounded operations against the reviewed target:

1. Stop the ordinary API/worker and apply only the transactional bottle-kind
   extension, preserving all existing box records and Alembic history.
2. Temporarily serve the changed authenticated API through existing routing
   with application lifespan disabled. Explain that stopping the ordinary
   launcher also interrupts its scanner; uploads must remain fail-closed.
3. Use the authenticated explicit Bottle labels action for this exact order
   only. Do not drain the queue or activate unrelated workers.
4. Open the retained PDF through the protected product path and manually
   confirm three sheets, nine labels, VIAL 1–3 for each saved SUB, each SUB's
   own allergens and exact 6.50 ml extract sum. Leave manufacture/expiry blank.
   Confirm existing box PDF access and unchanged order/business facts.
5. Reconcile any unknown outcome before another attempt. Retain cleanup
   intents and perform only separately bounded, order/kind-scoped cleanup.
   Stop the temporary service at the end; ordinary startup requires separate
   authorization because it can synchronize schema and start unrelated jobs.

## Restrictions throughout review and execution

No tests, builds, typechecks, regression/release/completion wrappers, aggregate
workflow starts, ordinary startup migrations, screenshot tooling, production
deployment, order edits, reapproval, stock/financial changes or unrelated
feature activation. Do not run an automated completion hook as a substitute
for this manual approval process.

At the start of the main-workspace review, inspect whether configured checks
are already running and stop unexpected release workflows without restarting
them. Some workflows had auto-started before the fork's first inspection;
they were stopped, but that does not mean no checks executed.
