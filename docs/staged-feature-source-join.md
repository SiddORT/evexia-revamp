# Staged feature source join

The merged Doctor Spotlight and Product Category Tags migrations both retain
`0132_stellergo_library` as their predecessor. This produced two source heads,
so post-merge setup stopped at `MULTIPLE_OR_MISSING_SOURCE_HEADS`, before its
database synchronization step.

`0134_spotlight_category_merge` joins those two named revisions without DDL or
data operations. Neither existing migration was rewritten. Its explicit
operator-only classification preserves staging, and the source-integrity
manifest includes both branches and the join.

The development target remains `0124_it_order_documents`; this source repair
does not activate Spotlight, tags, Stellergo or any intervening feature.
The single-head safeguard and post-merge script remain unchanged.

This repair was limited to source/diff inspection and integrity-hash metadata
preparation. No database access or mutation, migration execution, setup retry,
service/workflow restart, tests, builds, typechecks, regression/release checks,
completion wrappers or screenshots were performed. Setup success and runtime
availability remain unverified; a separate approved setup retry is needed.
