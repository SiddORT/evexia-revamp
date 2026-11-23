# Bulk Extract & Dilution — implementation boundaries and verification

## Scope

Settings → Immunotherapy → Extract & Dilution uses a finite, explicit category
and canonical-dosage selection. The same six independent Single/Double/Triple
ranked Extract/Dilution pairs replace every selected Cartesian-product target.
Inactive categories remain eligible; deleted categories do not. Select all
ignores search, collects all pages, validates catalogue fingerprints, and applies
membership once only. Future categories are not a wildcard membership.

The explicit safety limit is 1,000 combinations per snapshot/save, with at most
1,000 category identities. An oversized directory or combination selection is
rejected without truncation, splitting, partial selection or partial saving.

## Source-level safeguards

- Both bulk operations use the existing protected Super Admin authorization,
  zone-policy/configuration locks, transaction wrapper and encryption scope.
- Snapshot is a read-only POST, not a mutation or a replayable save.
- Write validates unique categories/dosages and exactly one expected version for
  every Cartesian-product member. Every selected category must still exist,
  every configuration must decrypt and validate, and every dosage version must
  match before any row is changed.
- One transaction encrypts and persists all category payloads and category audit
  events. Unselected dosage blocks and legacy evidence remain in the payload.
  An exception rolls everything back. Existing single-target endpoints remain.
- Per-dosage versions increase exactly once; the category storage revision
  increases once per affected category. Shared locks serialize writes with
  placements, without changing clinical assignment or saved orders.
- Mixed editor fields use an unresolved sentinel distinct from blank and zero.
  Explicit entry or “Clear to not recorded” is required for each. Reloading a
  newly mixed field does not convert an untouched old blank into a clear.
- Confirmation names all selected categories and dosages, states the Cartesian
  count and warns that all six pairs, including blanks, replace every target.
- The authenticated transport and settings adapter both validate complete,
  unique acknowledgement membership, policy, exact version increments and exact
  normalized quantities. The adapter also validates all six positions and
  retained legacy evidence. Response ordering is not assumed.
- Failed or unconfirmed writes retain edits and selections and block writes.
  Recovery explicitly reloads the complete selection, exposes per-combination
  saved values/versions, and requires comparison acceptance. Nothing is
  automatically replayed. Expected-version checks still protect against an
  earlier delayed request that arrives after this reload.
- Async loads and selection confirmations are generation-gated. Selection,
  saving and navigation are guarded during pending operations. Select all
  supports cancellation without partially applying the collected pages.

## Contract generation

The offline scoped exporter updates only the Extract settings schemas/routes.
The isolated Orval configuration generates bulk and category helpers without
calling the package codegen wrapper or its chained checks. Existing category
response declarations are synchronized from that generated shape. Other
contracts, refinements and generated operation behavior are retained.

## Verification limits

As explicitly requested, no regression suites, release checks, release
validators, root build/typecheck wrappers, managed preview workflows or browser
screenshots were run. Source/contract inspection, syntax parsing and isolated
offline schema/client generation are the only verification performed here.

Runtime database rollback, authorization, concurrent writes, network-loss
recovery, keyboard/focus behavior and responsive layout have **not** been
executed or browser-verified in this task. No deployment or production
activation was performed.
