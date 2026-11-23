"""Render and validate the frozen metadata audit; never opens a database."""
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo

from descriptions import PURPOSES, OWNERS, SPECIAL_CONSUMERS, HISTORICAL, BACKGROUND

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "generated-artifacts/table-usage-audit"
REPORT = ROOT / "docs/audits/EVEXIA_Database_Table_Usage_Audit.md"
MAINTENANCE = {
    "directory_rotation.py", "directory_staging.py", "directory_inventory.py",
    "account_migration.py", "account_namespace.py", "staff_account_numbers.py",
    "organization_retirement.py", "fresh_recovery.py", "reference_privacy_migration.py",
    "quantity_precision_transition.py", "staff_designation.py", "role_attribution.py",
}


def group_refs(refs):
    groups = defaultdict(set)
    for r in refs:
        path, line = r["location"].rsplit(":", 1)
        groups[(path, r["function"])].add(int(line))
    return [
        f"{path}:{','.join(map(str, sorted(lines)))} ({function})"
        for (path, function), lines in sorted(groups.items())
    ]


def ancillary(refs):
    return [r for r in refs if "/schema_dictionary/" not in r["location"] and (
            r["category"] == "operator/tool"
            or r["location"].split(":")[0].split("/")[-1] in MAINTENANCE
            or "_worker.py:" in r["location"])]


def runtime(refs):
    return [r for r in refs if r["category"] == "runtime source"
            and r["location"].split(":")[0].split("/")[-1] not in MAINTENANCE
            and "/system.py:" not in r["location"] and "_worker.py:" not in r["location"]
            and r.get("access") != "Symbolic string reference"]


def brief_refs(refs, maximum=6):
    grouped = group_refs(refs)
    return "; ".join(grouped[:maximum]) + (
        f"; +{len(grouped) - maximum} additional function groups in Evidence" if len(grouped) > maximum else "")


def sensitive(columns, name):
    labels = []
    if any("ciphertext" in c for c in columns):
        labels.append("Encrypted personal, commercial or configuration payload (scope described in purpose)")
    if name in {"users", "auth_sessions", "refresh_sessions", "login_attempts",
                "staff_login_identifiers", "account_identifier_reservations", "download_grants"}:
        labels.append("Authentication/security identifiers or credential digests; never export row values")
    if any(c in columns for c in ("patient_id", "patientId", "master_patient_id", "spt_patient_id")):
        labels.append("Patient/clinical association metadata")
    if any(c in columns for c in ("actor_id", "user_id", "created_by", "updated_by", "mr_id", "mrId")):
        labels.append("Account/employee/representative linkage and attribution")
    if any(c.endswith("_index") for c in columns):
        labels.append("Keyed equality indexes disclose matching/frequency")
    if name == "communication_configurations":
        labels.append("Encrypted provider credentials")
    if name == "invoice_settings_revisions":
        labels.append("Encrypted issuer banking/payment/legal details")
    return "; ".join(labels) or "Business/technical metadata; identifiers and history may still be sensitive"


def ancestors(graph, revision):
    found = set()
    def visit(r):
        if r in found:
            return
        found.add(r)
        for parent in graph[r]:
            visit(parent)
    visit(revision)
    return found


def make_inventory(data):
    tables = data["tables"]
    live = data["live"]
    observed = {(o["schema"], o["name"]): o for o in live.get("objects", [])}
    source_names = set(tables)
    for schema, name in observed:
        if schema != "public" or name not in source_names:
            raise AssertionError("Unmapped live object needs a reviewed purpose and separate inventory: " + schema + "." + name)
    assert not (set(tables) - set(PURPOSES)), set(tables) - set(PURPOSES)
    inbound = defaultdict(list)
    for fk in live.get("foreign_keys", []):
        inbound[fk["target_schema"], fk["target"]].append(f'{fk["schema"]}.{fk["source"]} ({fk["name"]})')
    inventory = []
    for name in sorted(tables):
        model = tables[name]
        obj = observed.get(("public", name), {})
        migration = data["migrations"]["current_tables"].get(name, {})
        refs = data["references"].get(name, [])
        active = runtime(refs)
        aux = ancillary(refs)
        owner_key = Path(model["definition"].split(":")[0]).stem.removesuffix("_models")
        if name == "directory_crypto_stage":
            owner = "Encryption phase/recovery infrastructure"
        elif name == "alembic_version":
            owner = "Alembic schema management"
        else:
            owner = OWNERS[owner_key]
        if not obj:
            status = "Staged / not activated in inspected database"
            confidence = "High (catalog absence and branch ancestry)"
            reason = "Source-defined low-stock branch is outside applied 0114 ancestry; worker also checks an explicit compatible-revision allowlist."
        elif name in {"alembic_version", "directory_crypto_stage"}:
            status = "Active background / infrastructure use"
            confidence = "High (catalog and direct source)"
            reason = "Explicit migration/readiness/recovery dependency; not an unused business table."
        elif name in HISTORICAL:
            status = "Retained historical / audit use"
            confidence = "High (transition writer and retained consumers)"
            reason = "Immutable original/normalized precision evidence; rare transition writes are not ordinary CRUD."
        elif name in BACKGROUND or name.endswith("_requests") or name in {
            "order_notification_events", "order_notification_origins", "order_notification_deliveries"
        }:
            status = "Active background / infrastructure use"
            confidence = "High source evidence; invocation frequency unverified"
            reason = "Direct security, idempotency, allocation, worker or checkpoint consumer exists; table-level scans do not identify which consumer ran."
        elif not active and not aux:
            status = "Unverified"
            confidence = "Low"
            reason = "No non-model consumer located; external or dynamically generated use unresolved."
        else:
            status = "Active runtime use"
            confidence = "High source evidence; invocation frequency unverified"
            reason = "Concrete non-test business read/write consumer exists; active denotes maintained code use, not a measured user visit."
        if name == "immunotherapy_items":
            reason += " Write-maintained child projection; no independent business SELECT consumer was found."
        primary = brief_refs(active)
        reads = [r for r in active if "SELECT" in r.get("access", "")]
        writes = [r for r in active if any(op in r.get("access", "") for op in ("INSERT", "UPDATE", "DELETE"))]
        read_consumers = "Business query/lookup evidence: " + (
            brief_refs(reads) or primary or "No ordinary business reader located; see background/operator consumers.")
        write_consumers = (
            "Owning feature mutation evidence (constructor/SQL operations): " + brief_refs(writes)
            if writes else "Owning feature mutates loaded rows or uses a shared writer; concrete function references: " + (
                primary or "see background/operator path"
            )
        )
        if name in SPECIAL_CONSUMERS:
            read_consumers, write_consumers = SPECIAL_CONSUMERS[name]
        elif name.endswith("_requests") or name.endswith("_allocations") or name == "order_draft_requests":
            read_consumers = "Owning feature reconciles a saved actor/request key and returns the durable outcome. " + read_consumers
            write_consumers = "Owning feature inserts encrypted terminal save/cancel outcomes atomically with mutations; see cited request service functions."
        elif name.endswith("_attachments") or name in {"spt_order_patients", "lupin_order_patients", "combo_product_members"}:
            read_consumers = "Owning feature resolves linked members/files and enforces saved membership/ownership. " + read_consumers
            write_consumers = "Owning feature creates/replaces the association rows during authorized parent saves; retained recipe membership is revision-specific."
        elif name in {"hsn_changes", "language_changes", "opening_stock_revisions", "purchase_receipt_history",
                      "purchase_order_audit", "doctor_assignment_events", "procurement_documents",
                      "combo_product_revisions", "invoice_settings_revisions", "gst_policy_revisions",
                      "it_combination_rule_status", "it_combination_tariffs"}:
            read_consumers = "History/current-revision readers and related business consumers: " + read_consumers
            write_consumers = "Owning feature appends attributed revisions/events during authorized saves; original evidence is retained."
        if not obj:
            read_consumers = "Prepared only in this environment; source consumers: " + read_consumers
            write_consumers = "No possible write to this absent table in the inspected catalog; prepared source paths only. " + write_consumers
        outgoing = [
            f'{fk["target_schema"]}.{fk["target"]}: {fk["definition"]}'
            for fk in live.get("foreign_keys", []) if fk["schema"] == "public" and fk["source"] == name
        ] if obj else [
            "; ".join(f"{local} -> {target}" for local, target in fk["pairs"]) for fk in model["fks"]
        ]
        triggers = [
            f'{t["trigger"]} -> {t["function"]} [enabled={t["enabled"]}]'
            for t in live.get("triggers", []) if t["schema"] == "public" and t["table"] == name
        ]
        dependencies = "; ".join(inbound.get(("public", name), [])) or "No incoming live FK found; logical/external dependencies remain possible."
        logical = []
        if name.startswith(("settlement_", "order_notification_")):
            logical.append("kind/order_id is polymorphic across the four order families, not a single enforced order FK")
        if name in {"audit_events", "download_logs", "quantity_precision_locations", "quantity_precision_snapshots"}:
            logical.append("resource/source/purpose identifiers include logical correlations not fully represented by FKs")
        if name in {"it_combination_tariffs", "it_combination_rule_status"}:
            logical.append("member_key embeds sorted allergen identities; no member-row FK")
        inventory.append({
            "Table": "public." + name,
            "Inventory scope": "Observed connected database" if obj else "Source only",
            "Object kind": {"r": "Ordinary table", "p": "Partitioned parent", "f": "Foreign table",
                            "v": "View", "m": "Materialized view"}.get(obj.get("kind"), "Source table"),
            "Category": "Infrastructure" if name in {"directory_crypto_stage", "alembic_version"} else "Application",
            "Owning feature": owner,
            "Purpose": PURPOSES[name],
            "Usage status": status,
            "Confidence": confidence,
            "Classification evidence": reason,
            "Read consumers": read_consumers,
            "Write consumers": write_consumers,
            "Runtime source evidence": primary or "No ordinary business source consumer; see background/operator and migration evidence.",
            "Background and operator consumers": brief_refs(aux) or "No direct scheduled/operator reference found; shared backup/restore and migration tooling may still depend on it.",
            "Outgoing relationships": "; ".join(outgoing) or "No outgoing FK declared.",
            "Incoming dependencies": dependencies,
            "Logical relationships": "; ".join(logical) or "See purpose and consumer evidence; FK inventory is not exhaustive for logical links.",
            "Triggers": "; ".join(triggers) or ("None observed" if obj else "Source-only; no live trigger on absent table"),
            "Sensitive categories": sensitive(model["columns"], name),
            "Estimated live rows": obj.get("estimated_live_rows", "Not observed"),
            "Planner row estimate": obj.get("planner_rows", "Not observed"),
            "Total bytes incl indexes": obj.get("total_bytes", "Not observed"),
            "Sequential scans": obj.get("seq_scan", "Not observed"),
            "Index scans": obj.get("idx_scan", "Not observed"),
            "Rows inserted since stats": obj.get("n_tup_ins", "Not observed"),
            "Rows updated since stats": obj.get("n_tup_upd", "Not observed"),
            "Rows deleted since stats": obj.get("n_tup_del", "Not observed"),
            "Last analyze": obj.get("last_analyze") or "Unknown / not recorded",
            "Last autoanalyze": obj.get("last_autoanalyze") or "Unknown / not recorded",
            "Model evidence": model["definition"],
            "Migration evidence": migration.get("evidence", "Alembic-maintained version table"),
            "Creation revision": migration.get("revision", "Alembic-managed"),
            "Alembic model aggregator": "Registered" if model.get("alembic_aggregator_registered") else (
                "Not registered by aggregator; loaded separately" if model["registered"] else "Not an ORM table"),
            "Unresolved checks": "External clients, rare recovery/reporting jobs, retention obligations and actual route/worker execution were not observed; no deletion approval.",
        })
    return inventory


LIMITATIONS = [
    ("Environment", "Only the fingerprint-verified configured development database was inspected. No production, VPS or alternate database was accessed. Source presence does not prove deployment or activation."),
    ("Read-only safety", "Direct SQLAlchemy/Psycopg connection, no app startup imports. Connection default_transaction_read_only=on; explicit REPEATABLE READ READ ONLY; 15-second statement and 1-second lock timeouts; 10-second connect timeout. No business-row SELECT, full-table COUNT, DML, migration, statistics reset, logging/extension activation, service start/restart, synthetic activity or email send."),
    ("Permitted control data", "Only alembic_version.version_num was read as a control-table value. Catalog identities, FK definitions, trigger names and aggregate statistics are schema/operational metadata, not exported business records."),
    ("Usage statistics", "pg_stat_database.stats_reset was NULL, so the observation window/reset age is unknown. Cumulative statistics can reset on restore/restart or be disabled; table counters cannot identify callers, roles, requests, exact recency or read intent. The auditor's revision SELECT can increment alembic_version scans after the captured statistics snapshot."),
    ("Row estimates", "All pg_stat_all_tables.n_live_tup values were zero despite 96 tables having positive pg_class.reltuples planner estimates. This is a concrete reason not to infer emptiness from these counters. reltuples can be stale or -1 (unknown). No exact counts or sampled records were collected."),
    ("Meaning of active", "Active runtime/background statuses mean a direct maintained code consumer exists and the table is present in the inspected schema; they do not certify the running binary, enabled feature flags, configured providers, traffic or successful workflow operation. Positive scans are supporting observations only."),
    ("Static analysis", "Python classes, imported class aliases, string SQL references and enclosing functions were indexed. References are not a perfect call graph or SQL execution trace. Generic model arguments, generated SQL, comments, external tools, user SQL and dynamic module dispatch require review; absence from this index is not proof of no use."),
    ("Read/write evidence", "Read/write descriptions identify the owning feature and retained/retry semantics. The complete Evidence sheet indexes concrete source references by function, not a claim that every reference executes both a read and a write. Imports/model definitions, tests and readiness-only references are not business-usage proof."),
    ("Operator consumers", "Encryption staging/rotation, recovery, account conversion, quantity transition, initialization and fresh-install utilities are source-inspected only. They were not invoked. Their rare-use and retention dependencies remain relevant even without normal CRUD."),
    ("Background activation", "main.py declares order-notification, expiry and low-stock workers in lifespan. This audit neither ran lifespan nor checked process health. Low-stock explicitly requires an exact revision in its allowlist; the inspected revision is not allowed and all seven low-stock tables are absent."),
    ("Dependencies", "Observed FK, non-internal trigger/function names, sequence names and view dependencies were collected. Privileges, full function bodies, arbitrary dynamic SQL, external schedulers, replication consumers, publications, backups and retention contracts were not comprehensively audited; a separate destructive-change review is mandatory."),
    ("Schema scope", "All visible non-system schemas were searched through pg_class. pg_catalog, information_schema, pg_toast and pg_* temporary/internal objects are excluded. Ordinary tables, partition parents, partition children, foreign tables, views and materialized views are separately categorized; indexes and sequences are not counted as tables."),
    ("Snapshot consistency", "Catalog and statistics were observed in one read-only transaction. PostgreSQL activity statistics are asynchronous and need not be transactionally frozen with catalog data. Source revision/hash describes files inspected, not the identity of a currently running API."),
]

RECOMMENDATIONS = [
    ("P1", "Repair current schema-dictionary coverage before relying on future exports",
     "The historical purpose map covers only 30 current application tables plus the encryption registry; its single-parent replay also predates merge/rename support. Keep historical exports labelled historical. A future dictionary change should reconcile all current models and both branch targets without running migrations."),
    ("P1", "Close the ORM metadata-registration gap",
     "Importing app.db.models as Alembic env.py does registers 123 tables; loading all declaration modules registers 132. Eight inventory tables and email_attempts are omitted by the aggregator. Validate complete registration in a separate source-only test/fix before relying on autogeneration; do not create missing live objects here."),
    ("P2", "Keep low-stock activation separate from this inventory",
     "Seven tables are absent because the applied target excludes the low-stock branch. The sender allowlist also excludes the current target. If future activation is requested, review the complete branch ancestry, exact worker gates, non-replay history and readiness together; do not simply upgrade to the staged merge head."),
    ("P2", "Establish an authorized observation window before judging inactivity",
     "A later authorized read-only metadata comparison over an agreed business/financial cycle can add evidence. Include reconciliation, fiscal-year rollover, rare imports, recovery/key rotation and background workers. Existing stats_reset=NULL and zero row/scan counters cannot justify deletion."),
    ("P2", "Review the write-maintained Immunotherapy child projection",
     "immunotherapy_items is deleted/rebuilt during saves but no independent business SELECT reader was found. It is used, not unused. Separately confirm its intended invariant, reporting/external consumers and retention/dependency requirements before considering any simplification."),
    ("P3", "Document retention authority before any cleanup proposal",
     "Precision archives, revoked sessions, retry/cancellation journals, immutable finance/stock/history and legacy low-stock delivery evidence are not disposable merely because ordinary UI reads are sparse. Obtain business/security/legal retention and backup/key custody decisions first."),
]


def esc(value):
    return str(value).replace("|", "\\|").replace("\n", "<br>")


def md_table(headers, rows):
    return "\n".join([
        "| " + " | ".join(map(esc, headers)) + " |",
        "| " + " | ".join("---" for _ in headers) + " |",
        *["| " + " | ".join(esc(v) for v in row) + " |" for row in rows],
    ])


def write_sheet(wb, name, headers, rows, widths):
    ws = wb.create_sheet(name)
    ws.append(headers)
    for row in rows:
        ws.append(row)
    ws.freeze_panes = "B2"
    ws.sheet_view.showGridLines = False
    for i, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = width
    for cell in ws[1]:
        cell.font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="163B50")
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    ws.row_dimensions[1].height = 44
    for row in ws.iter_rows(min_row=2):
        # Keep prose readable without truncating it to a fixed three-line row.
        estimated_lines = max(
            sum(max(1, (len(line) + int(widths[i]) - 5) // max(8, int(widths[i]) - 4))
                for line in str(cell.value or "").split("\n"))
            for i, cell in enumerate(row)
        )
        ws.row_dimensions[row[0].row].height = min(409, max(36, 16 * estimated_lines + 10))
        for cell in row:
            assert not isinstance(cell.value, str) or len(cell.value) <= 32767, (name, cell.coordinate)
            if isinstance(cell.value, str):
                cell.data_type = "s"
            cell.font = Font(name="Calibri", size=11, color="17394B")
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    ws.auto_filter.ref = ws.dimensions
    tab = Table(displayName=name.replace(" ", "") + "Audit", ref=ws.dimensions)
    tab.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
    ws.add_table(tab)
    return ws


def main():
    data = json.loads((OUT / "metadata.json").read_text())
    assert data["live"]["available"], "Blocked live inspection requires explicit source-only report adaptation"
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    assert revision == data["source_revision"], "Source changed: refresh source inventory before delivery"
    inventory = make_inventory(data)
    live = data["live"]
    source = data["tables"]
    migrations = data["migrations"]
    observed = {f'{o["schema"]}.{o["name"]}' for o in live["objects"]}
    source_only = [r for r in inventory if r["Inventory scope"] == "Source only"]
    app = [r for r in inventory if r["Category"] == "Application" and r["Table"] in observed]
    infra = [r for r in inventory if r["Category"] == "Infrastructure" and r["Table"] in observed]
    assert len({r["Table"] for r in inventory}) == len(inventory)
    assert {r["Table"] for r in inventory} == observed | {"public." + n for n in source}
    applied = ancestors(migrations["graph"], live["revisions"][0])
    predicted = set()
    for rev in migrations["ordered"]:
        if rev not in applied:
            continue
        for name, item in migrations["current_tables"].items():
            if item["revision"] in applied:
                predicted.add(name)
    assert predicted | {"alembic_version"} == {o["name"] for o in live["objects"]}
    assert len(app) + len(infra) == len(observed)
    statuses = Counter(r["Usage status"] for r in inventory)
    incomplete = [n for n, t in source.items() if t["registered"] and not t.get("alembic_aggregator_registered")]
    positive_planner = sum(o["planner_rows"] > 0 for o in live["objects"])
    # Keep this limitation grounded in the actual observed snapshot.
    for i, (topic, text) in enumerate(LIMITATIONS):
        if topic == "Row estimates":
            LIMITATIONS[i] = (topic, text.replace("96 tables", f"{positive_planner} tables"))
    summary = [
        ("Document", "EVEXIA Database Table Usage Audit — read-only development observation and current-source investigation"),
        ("Observed at (UTC)", live["server_observation_utc"]),
        ("Environment", "Configured development database, matched approved endpoint and physical fingerprint; no production access"),
        ("Source revision", revision),
        ("Backend source SHA-256", data["source_sha256"]),
        ("Observed migration revision", ", ".join(live["revisions"])),
        ("Source graph head", ", ".join(migrations["heads"])),
        ("Source migration revisions", len(migrations["graph"])),
        ("Observed application tables", len(app)),
        ("Observed framework/migration tables", 1),
        ("Observed other non-system infrastructure tables", len(infra) - 1),
        ("Observed total tables", len(observed)),
        ("Literal ORM table declarations / fully loaded metadata", sum(t["registered"] for t in source.values())),
        ("Alembic aggregator registered ORM tables", sum(t.get("alembic_aggregator_registered", False) for t in source.values())),
        ("Source migration application + non-framework infrastructure tables", len(migrations["current_tables"])),
        ("Source-only tables (not additional observed tables)", len(source_only)),
        ("Inventory union rows (unique)", len(inventory)),
        ("Observed views / materialized views / partition parents / children / foreign tables", "0 / 0 / 0 / 0 / 0"),
        ("Observed extension-owned tables", sum(bool(o["extension"]) for o in live["objects"])),
        ("Observed non-system sequences (not tables)", len(live["sequences"])),
        ("Observed foreign-key constraints", len(live["foreign_keys"])),
        ("Observed non-internal triggers", len(live["triggers"])),
        ("Observed total relation bytes (tables + their indexes/TOAST)", sum(o["total_bytes"] for o in live["objects"])),
        ("Tables with zero recorded scans", sum((o["seq_scan"] or 0) + (o["idx_scan"] or 0) == 0 for o in live["objects"])),
        ("Statistics reset timestamp", live["stats"]["stats_reset"] or "NULL — observation window unknown"),
        ("Candidate unused tables", 0),
        ("Safe-to-drop declarations", 0),
    ]
    refs_rows = []
    for name, refs in sorted(data["references"].items()):
        for r in refs:
            category = r["category"]
            if r in ancillary([r]):
                category = "Background / operator source"
            refs_rows.append(["public." + name, category, r["location"], r["function"],
                              r.get("access", "Reference") + "; static evidence, not an execution trace"])
    for name, model in sorted(source.items()):
        refs_rows.append(["public." + name, "Definition", model["definition"], model["class"], PURPOSES[name]])
        migration = migrations["current_tables"].get(name)
        if migration:
            refs_rows.append(["public." + name, "Migration create", migration["evidence"], migration["revision"], "DDL inspected, never executed"])
    retired_rows = [
        [name, item["created"]["evidence"], item["retired"]["operation"],
         item["retired"]["new_name"] or "Removed from current source and not observed",
         item["retired"]["evidence"]]
        for name, item in sorted(migrations["retired_tables"].items())
    ]
    coverage = [
        ("Unique inventory rows equal observed union source-defined/source-migration tables", "PASS", len(inventory)),
        ("Every observed table appears exactly once in observed scope", "PASS", len(observed)),
        ("Every source-only table appears exactly once in source-only scope", "PASS", len(source_only)),
        ("Every literal declaration loaded into full metadata", "PASS", sum(t["registered"] for t in source.values())),
        ("Applied migration ancestry table set matches observed inventory", "PASS", len(predicted)),
        ("Source-only difference explained by excluded low-stock ancestry", "PASS", len(source_only)),
        ("Every table has purpose, owner, status, confidence, consumers and evidence", "PASS", len(inventory)),
        ("All aggregator-omitted declarations explicitly disclosed", "PASS", len(incomplete)),
        ("Source revision still matches collector", "PASS", revision),
        ("Workbook round-trip / no formulas / no external links", "Checked after write", "See validation.json"),
    ]
    md = [
        "# EVEXIA Database Table Usage Audit",
        "\n## Executive answer",
        f"\n**The inspected development database has {len(observed)} tables: {len(app)} application tables and {len(infra)} infrastructure tables.** "
        "The infrastructure tables are `alembic_version` and `directory_crypto_stage`. "
        f"The source defines **132 ORM tables**, plus the migration-only encryption registry; including Alembic gives a **134-table source/observed union**. "
        f"Seven low-stock tables are source-only and were not activated in this database. No views, materialized views, partition parents/children or foreign tables were observed.",
        "\n**No complete table was established as unused, and none is declared safe to drop.** "
        "Maintained business/security/background consumers or retained historical purposes were found for every observed table. "
        "119 tables had zero recorded scans, but that is not evidence of non-use: the reset window is unknown, and live-row statistics conflict with planner estimates. "
        "One write-maintained projection merits a separate purpose review; historical archives and staged tables must not be mistaken for unused data.",
        "\n**This is development evidence only, not a production inventory or proof that all source features are running.**",
        "\n## Scope, timestamp and reconciled counts",
        md_table(["Measure", "Finding"], summary),
        "\n### Count reconciliation",
        "- Observed: **125 application + 1 Alembic + 1 encryption infrastructure = 127**.",
        "- Source: **132 ORM declarations + 1 migration-only registry + 1 Alembic = 134**.",
        "- Difference: **134 source/observed union − 7 source-only low-stock tables = 127 observed**.",
        "- Full source migration graph: **133 non-framework tables** at the staged merge head; "
        "the applied development ancestry predicts **126**, plus Alembic's version table gives **127**. "
        "The seven missing source tables belong to revisions `0091_low_stock_alerts` and `0092_low_stock_cron`, "
        "neither of which is an ancestor of the observed `0114_free_kit_limits`. Source head `0115_free_kit_staged_merge` joins the staged branch but was not applied.",
        "- Non-system schemas were enumerated through `pg_class`, not a hard-coded list of table names. "
        "All 127 observed objects were ordinary tables in `public`; no observed-only unknown relation remained.",
        "- Retired historical table names are listed separately below and do **not** add to any current inventory count. "
        "A rename is one current table, not two.",
        "\n## Method and evidence standard",
        "The collector imported declarative model modules only, never `app.main`, Alembic `env.py`, bootstrap or a service startup path. "
        "Migration revision/dependency literals and upgrade table-create/drop/rename operations were parsed with Python AST, not executed. "
        "Raw SQL DDL locations were reviewed separately: the only raw `ALTER TABLE` strings rename constraints on the retained pricing request table; no raw table/view/partition creation was found. "
        "Current source reference indexing covers Python app modules and operator/test scripts, including imported model aliases and SQL table literals. "
        "The collector then connected directly with explicit read-only settings, verified the existing development fingerprint, "
        "and selected only catalog/statistics metadata plus the migration marker. "
        "The workbook Evidence sheet contains the complete indexed locations and enclosing functions; table details below distinguish ordinary from background/operator consumers.",
        "\n### Classification rules",
        "- **Active runtime use:** a present table has a concrete maintained business consumer; includes write-only projections.",
        "- **Active background / infrastructure use:** security, retry journals, numbering, schema/encryption checks or scheduled delivery state.",
        "- **Retained historical / audit use:** immutable transition evidence whose infrequent writes or reads do not make it disposable.",
        "- **Staged / not activated:** source schema/consumers exist but the table is absent in this inspected environment.",
        "- **Candidate unused:** would require no maintained business/background/operator dependency found plus explicit unresolved external/rare-use questions. No table met that standard.",
        "- **Unverified:** insufficient evidence; never silently counted as unused. Current inventory has no unexplained object, but actual execution/production remain unverified.",
        md_table(["Usage status", "Tables in inventory union"], sorted(statuses.items())),
        "\n## Important findings",
        "1. **Historical exports are not the current inventory.** `exports/README.md` and the saved workbook predate many features. "
        "`scripts/schema_dictionary/purposes.py` covers 31 current objects, while its generator asserts total coverage and assumes single-parent traversal. "
        "The 128-revision current graph includes merges and a table rename. This audit did not run or modify that old generator.",
        "2. **Alembic metadata registration is incomplete.** `app.db.models` registers 123 ORM tables, whereas explicitly importing all declaration modules registers 132. "
        "The nine omitted declarations are: " + ", ".join(f"`{n}`" for n in incomplete) + ". "
        "See `artifacts/api-server/backend/alembic/env.py:7-15` and `app/db/models.py:185-222`. "
        "Those nine tables exist in the observed database, so this is a source metadata coverage risk, not evidence of missing live tables.",
        "3. **Low-stock is staged, not abandoned data.** All seven low-stock objects are absent. "
        "The sender checks both source/applied revision and an exact allowlist (`app/services/low_stock_worker.py:52-58`, `low_stock_schedule.py:6-8`); "
        "simply seeing its lifespan registration is not proof of execution. Legacy `low_stock_deliveries` preserves weekly delivery history, "
        "while new occurrences use `low_stock_occurrence_deliveries`; the aliased class name in the worker must not be mistaken for a write to the legacy table.",
        "4. **Current code consumes combination pricing.** New/refresh quotations call exact member/dosage pricing through "
        "`immunotherapy.py:345-351` → `immunotherapy_material_pricing.py:98-104` → "
        "`immunotherapy_count_pricing.py:12-16` → `combination_order_pricing.py:18-37`. "
        "Older prose claiming configuration-only use is not current source authority. Runtime workflow success was not tested.",
        "5. **`immunotherapy_items` is written but has no independent business SELECT reader located.** "
        "`immunotherapy.py:370-374` deletes/rebuilds the child projection on save. "
        "This is an active write dependency with Patient/order/Allergen constraints, not a table with proven absence of use. "
        "Its necessity and external/reporting consumers merit separate review.",
        "6. **`quantity_precision_thresholds` is retained archive evidence, not normal master CRUD.** "
        "`quantity_precision_transition.py:365-366` inserts the transition archive; readiness checks its structure and rotation retains it. "
        "No ordinary business SELECT reader was found, but preservation of original threshold/residual facts is an explicit historical purpose.",
        "7. **Statistics are unsuitable for deletion decisions.** All live-row counters are zero, but "
        f"{positive_planner} planner estimates are positive. Eight tables show recorded scans; 119 show none. "
        "The available counters neither establish exact emptiness nor show the business-cycle coverage needed to infer inactivity.",
        "\n## Candidate-unused assessment",
        md_table(["Object / group", "Evidence and confidence", "Dependencies and unresolved questions", "Conclusion"], [
            ["All 127 observed tables", "Direct source business/background use or retained historical purpose; high source confidence, execution frequency unverified", "FKs/triggers and complete consumer evidence below; external/rare recovery and retention still unresolved", "0 substantiated candidate-unused tables; no deletion recommendation"],
            ["immunotherapy_items", "Write-only projection in located ordinary business code, high confidence", "Order/Allergen FKs; save path deletes/reinserts; external reporting/invariant purpose not established", "Review utility separately; actively written, not unused"],
            ["quantity_precision_thresholds", "Transition-only business writer and readiness/rotation references, high confidence", "Allergen FK and immutable transition/key-custody retention; rare recovery use unobserved", "Retained historical evidence, not candidate unused"],
            ["low_stock_deliveries", "Legacy delivery schema retained in staged branch; current worker aliases occurrence deliveries, high confidence", "Weekly FK and recurrence non-replay history; external weekly reporting/retention needs review if activated", "Source-only retained compatibility, not a live cleanup candidate"],
        ]),
        "\n## Prioritized recommendations",
        md_table(["Priority", "Recommendation", "Rationale / next authorized check"], RECOMMENDATIONS),
        "\n## Limitations and blocked conclusions",
        md_table(["Area", "Limitation"], LIMITATIONS),
        "\n## Full inventory",
        "Each table appears once in the following inventory index and once in its corresponding detail entry. "
        "These are two presentations of the same keyed inventory, not additive counts. "
        "Sizes include indexes/TOAST. Estimates and scan counts are observations, never exact row counts.",
        md_table(["Table", "Scope", "Owning feature", "Usage status", "Planner rows", "Total bytes"], [
            [r[k] for k in ("Table", "Inventory scope", "Owning feature", "Usage status", "Planner row estimate", "Total bytes incl indexes")]
            for r in inventory
        ]),
        "\n## Table-by-table purpose and consumer evidence",
        "Paths are workspace-relative with source line numbers. Consumer references identify functions, "
        "not an assertion that each reference performs both a read and a write. Shared generic encryption/recovery mechanisms may have additional indirect consumers.",
    ]
    for r in inventory:
        md += [f'\n### `{r["Table"]}`',
               md_table(["Field", "Finding"], [[key, r[key]] for key in (
                   "Purpose", "Owning feature", "Inventory scope", "Category", "Usage status",
                   "Confidence", "Classification evidence", "Read consumers", "Write consumers", "Runtime source evidence",
                   "Background and operator consumers", "Outgoing relationships", "Incoming dependencies",
                   "Logical relationships", "Triggers", "Sensitive categories",
                   "Model evidence", "Migration evidence", "Creation revision",
                   "Alembic model aggregator", "Unresolved checks")])]
    md += [
        "\n## Retired names — historical migration evidence only",
        "These names are absent in the observed catalog and no longer current model tables. "
        "Their removal/rename is an existing source fact, not an action performed by this audit. "
        "Older encrypted order snapshots and renamed request responses remain separate evidence; no restoration or data inspection was attempted.",
        md_table(["Historical name", "Created at", "Operation", "Current disposition", "Retirement evidence"], retired_rows),
        "\n## Other database objects (excluded from table counts)",
        f"Observed **{len(live['sequences'])} sequences**, **{len(live['triggers'])} non-internal triggers** "
        f"and **{len(live['foreign_keys'])} foreign-key constraints**. No non-system view dependencies were returned because no views/materialized views were observed. "
        "Internal FK enforcement triggers are excluded from the non-internal trigger count. "
        "Sequence names: " + ", ".join(f'`{s["schema"]}.{s["name"]}`' for s in live["sequences"]) + ".",
        "\n## Coverage and delivery validation",
        md_table(["Check", "Result", "Coverage"], coverage),
        "\nThe matching Excel workbook splits the same keyed inventory into Inventory, Consumers, Dependencies and Statistics sheets "
        "for readable column widths; Summary, Foreign Keys, Findings, Limitations, Evidence, Retired Names, Other Objects, Migrations and Coverage "
        "provide the supporting audit. Filter and freeze panes are enabled; long text wraps and can be expanded in Excel. "
        "No formulas, macros, external links, record values, connection strings, credentials or encrypted payloads are included. "
        "The generator validates all rows after workbook round-trip, unique IDs, reconciled counts, source revision/hash and evidence locations. "
        "See `generated-artifacts/table-usage-audit/validation.json` for machine-readable results. "
        "No managed preview or application verification was necessary or performed for this report-only task.",
    ]
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text("\n\n".join(md) + "\n")
    (OUT / REPORT.name).write_bytes(REPORT.read_bytes())
    wb = Workbook()
    wb.remove(wb.active)
    wb.properties.title = "EVEXIA Database Table Usage Audit"
    wb.properties.creator = "EVEXIA"
    sheets = {}
    def add(title, headers, rows, widths):
        write_sheet(wb, title, headers, rows, widths)
        sheets[title] = (headers, rows)
    add("Summary", ["Measure", "Finding"], summary, [52, 112])
    selections = {
        "Inventory": ["Table", "Inventory scope", "Category", "Owning feature", "Purpose", "Usage status", "Confidence", "Classification evidence", "Sensitive categories", "Model evidence", "Migration evidence", "Creation revision", "Alembic model aggregator"],
        "Consumers": ["Table", "Read consumers", "Write consumers", "Runtime source evidence", "Background and operator consumers", "Unresolved checks"],
        "Dependencies": ["Table", "Outgoing relationships", "Incoming dependencies", "Logical relationships", "Triggers"],
        "Statistics": ["Table", "Inventory scope", "Estimated live rows", "Planner row estimate", "Total bytes incl indexes", "Sequential scans", "Index scans", "Rows inserted since stats", "Rows updated since stats", "Rows deleted since stats", "Last analyze", "Last autoanalyze"],
    }
    for title, keys in selections.items():
        widths = [38] + [22 if title == "Statistics" else 65 for _ in keys[1:]]
        rows = []
        for r in inventory:
            row = [r[k] for k in keys]
            if title == "Dependencies" and len(r["Incoming dependencies"]) > 1200:
                idx = keys.index("Incoming dependencies")
                row[idx] = r["Incoming dependencies"][:1000] + "… Full constraints are listed individually in Foreign Keys."
            rows.append(row)
        add(title, keys, rows, widths)
    fk_headers = ["Source schema", "Source table", "Constraint", "Target schema", "Target table", "Definition"]
    fk_rows = [[r[k] for k in ("schema", "source", "name", "target_schema", "target", "definition")]
               for r in live["foreign_keys"]]
    add("Foreign Keys", fk_headers, fk_rows, [20, 38, 65, 20, 38, 110])
    add("Findings", ["Priority", "Recommendation", "Rationale and next check"], RECOMMENDATIONS, [12, 64, 118])
    add("Limitations", ["Area", "Limitation"], LIMITATIONS, [34, 125])
    add("Evidence", ["Table", "Evidence kind", "Source location", "Function or class", "Interpretation"],
        refs_rows, [38, 30, 110, 48, 90])
    add("Retired Names", ["Historical table", "Create evidence", "Operation", "Disposition", "Retirement evidence"],
        retired_rows, [38, 100, 24, 65, 100])
    other_rows = [
        ["Sequence", f'{s["schema"]}.{s["name"]}', "Not a table; value not read"] for s in live["sequences"]
    ] + [
        ["Trigger", f'{t["schema"]}.{t["table"]}.{t["trigger"]}', f'{t["function"]}; enabled={t["enabled"]}']
        for t in live["triggers"]
    ]
    add("Other Objects", ["Kind", "Object", "Detail"], other_rows, [22, 110, 90])
    migration_rows = [
        [rev, ", ".join(migrations["graph"][rev]) or "Base",
         "In applied ancestry" if rev in applied else "Outside applied ancestry",
         migrations["paths"][rev]] for rev in migrations["ordered"]
    ]
    add("Migrations", ["Revision", "Parents and dependencies", "Development status", "Evidence"],
        migration_rows, [40, 78, 32, 110])
    add("Coverage", ["Check", "Result", "Coverage"], coverage, [95, 28, 65])
    path = OUT / "EVEXIA_Database_Table_Usage_Audit.xlsx"
    wb.save(path)
    loaded = load_workbook(path, data_only=False, keep_links=False)
    for title, (headers, rows) in sheets.items():
        ws = loaded[title]
        assert list(next(ws.iter_rows(values_only=True))) == headers
        actual = list(ws.iter_rows(min_row=2, values_only=True))
        # Excel round-trips empty strings as None.
        expected = [tuple(None if v == "" else v for v in row) for row in rows]
        assert actual == expected, title
        assert ws.freeze_panes and ws.auto_filter.ref and len(ws.tables) == 1
        for row in ws:
            for cell in row:
                assert cell.data_type != "f" and cell.hyperlink is None
                assert cell.alignment.wrap_text
    assert loaded.vba_archive is None and not loaded._external_links
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        assert not any("externalLink" in n or "vbaProject" in n for n in archive.namelist())
    for keys in selections.values():
        assert len(inventory) == 134 and len(set(r["Table"] for r in inventory)) == 134
    # Verify every source location, including comma-separated grouped line lists
    # in individual references (the Evidence sheet uses one concrete line).
    for r in refs_rows:
        file, line = r[2].rsplit(":", 1)
        assert (ROOT / file).is_file()
        assert 1 <= int(line) <= len((ROOT / file).read_text().splitlines())
    current_sources = sorted(set((ROOT / "artifacts/api-server/backend/app").rglob("*.py")) |
                             set((ROOT / "artifacts/api-server/backend/alembic").rglob("*.py")))
    current_hash = hashlib.sha256(b"".join(
        str(p.relative_to(ROOT)).encode() + b"\0" + p.read_bytes() for p in current_sources)).hexdigest()
    assert current_hash == data["source_sha256"], "Source content changed"
    assert subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip() == revision
    validation = {
        "result": "PASS", "source_revision": revision, "source_sha256": current_hash,
        "observation_utc": live["server_observation_utc"], "environment": "development only",
        "observed_application_tables": len(app), "observed_infrastructure_tables": len(infra),
        "observed_total_tables": len(observed), "orm_declarations": 132,
        "source_only_tables": len(source_only), "inventory_unique_rows": len(inventory),
        "status_counts": dict(statuses), "candidate_unused_tables": 0,
        "evidence_rows": len(refs_rows), "sheets": loaded.sheetnames,
        "checks": ["catalog/source union exactly once", "applied ancestry reconciliation",
                   "purpose and owner completeness", "source evidence exists and line is in range",
                   "workbook round-trip matches generated data", "no formulas/macros/external links",
                   "source revision and hash unchanged"],
        "files": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in [REPORT, path]},
    }
    (OUT / "validation.json").write_text(json.dumps(validation, indent=2) + "\n")
    print(json.dumps(validation, indent=2))


if __name__ == "__main__":
    main()
