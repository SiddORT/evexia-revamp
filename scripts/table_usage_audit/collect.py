"""Read-only metadata and static-source collector. Never imports the application."""
import ast
from collections import defaultdict
from datetime import datetime, timezone
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "artifacts/api-server/backend"
OUT = ROOT / "generated-artifacts/table-usage-audit"
OUT.mkdir(parents=True, exist_ok=True)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def ref(path, line):
    return f"{path.relative_to(ROOT)}:{line}"


def source_inventory():
    # Model imports register metadata only; no config/session/main/env imports.
    sys.path.insert(0, str(BACKEND))
    from app.db import models  # noqa: F401
    from app.db.base import Base
    classes = {}
    declarations = {}
    for path in sorted((BACKEND / "app/db").glob("*.py")):
        tree = ast.parse(path.read_text())
        for cls in [n for n in tree.body if isinstance(n, ast.ClassDef)]:
            for node in cls.body:
                if isinstance(node, ast.Assign) and any(
                    isinstance(t, ast.Name) and t.id == "__tablename__" for t in node.targets
                ):
                    name = ast.literal_eval(node.value)
                    assert name not in declarations
                    declarations[name] = {"class": cls.name, "definition": ref(path, node.lineno)}
                    classes[cls.name] = name
    alembic_registered = set(Base.metadata.tables)
    # Inspect the complete declared set too; env.py's aggregator currently omits
    # modules which the API later registers through service imports.
    for path in sorted((BACKEND / "app/db").glob("*models.py")):
        importlib.import_module("app.db." + path.stem)
    registered = set(Base.metadata.tables)
    tables = {}
    for name, definition in declarations.items():
        t = Base.metadata.tables.get(name)
        tables[name] = {
            **definition, "registered": name in registered,
            "alembic_aggregator_registered": name in alembic_registered,
            "columns": [c.name for c in t.c] if t is not None else [],
            "fks": [
                {"name": fk.name, "pairs": [
                    [e.parent.name, e.target_fullname] for e in fk.elements
                ]} for fk in t.foreign_key_constraints
            ] if t is not None else [],
        }
    assert registered <= set(declarations), "Nonliteral metadata table needs review"
    return tables, classes


def migration_inventory():
    revisions = {}
    paths = {}
    operations = []
    raw = []
    for path in sorted((BACKEND / "alembic/versions").glob("*.py")):
        tree = ast.parse(path.read_text())
        fields = {}
        for n in tree.body:
            if isinstance(n, ast.Assign):
                for t in n.targets:
                    if isinstance(t, ast.Name) and t.id in ("revision", "down_revision", "depends_on"):
                        fields[t.id] = ast.literal_eval(n.value)
        if "revision" not in fields:
            continue
        rev = fields["revision"]
        parents = []
        for key in ("down_revision", "depends_on"):
            val = fields.get(key)
            parents.extend([val] if isinstance(val, str) else val or [])
        revisions[rev] = parents
        paths[rev] = str(path.relative_to(ROOT))
        upgrade = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "upgrade")
        for n in ast.walk(upgrade):
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute):
                if isinstance(n.func.value, ast.Name) and n.func.value.id == "op":
                    if n.func.attr in ("create_table", "drop_table", "rename_table"):
                        assert n.args and isinstance(n.args[0], ast.Constant), ref(path, n.lineno)
                        operations.append({
                            "revision": rev, "operation": n.func.attr,
                            "table": ast.literal_eval(n.args[0]),
                            "new_name": ast.literal_eval(n.args[1]) if n.func.attr == "rename_table" else None,
                            "evidence": ref(path, n.lineno),
                        })
            if isinstance(n, ast.Constant) and isinstance(n.value, str) and re.search(
                r"\b(?:CREATE|ALTER|DROP)\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|MATERIALIZED|FUNCTION|TRIGGER|SEQUENCE)\b",
                n.value, re.I
            ):
                # Preserve location, not raw definitions (which can contain identities).
                raw.append({"revision": rev, "evidence": ref(path, n.lineno),
                            "kinds": sorted(set(re.findall(
                                r"\b(TABLE|VIEW|MATERIALIZED|FUNCTION|TRIGGER|SEQUENCE)\b", n.value, re.I)))})
    ordered = []
    def visit(rev):
        if rev in ordered:
            return
        for parent in revisions[rev]:
            visit(parent)
        ordered.append(rev)
    for rev in revisions:
        visit(rev)
    state = {}
    retired = {}
    for rev in ordered:
        for op in [o for o in operations if o["revision"] == rev]:
            name = op["table"]
            if op["operation"] == "create_table":
                assert name not in state
                state[name] = op
            elif op["operation"] == "drop_table":
                assert name in state
                retired[name] = {"created": state.pop(name), "retired": op}
            else:
                assert name in state and op["new_name"] not in state
                retired[name] = {"created": state[name], "retired": op}
                state[op["new_name"]] = {**state.pop(name), "renamed": op}
    heads = sorted(set(revisions) - {p for parents in revisions.values() for p in parents})
    return {"graph": revisions, "paths": paths, "heads": heads, "ordered": ordered,
            "current_tables": state, "retired_tables": retired, "raw_ddl": raw}


def references(tables, classes):
    names = set(tables) | {"alembic_version", "directory_crypto_stage"}
    evidence = defaultdict(list)
    files = list((BACKEND / "app").rglob("*.py")) + list((ROOT / "scripts").rglob("*.py"))
    for path in sorted(files):
        if "table_usage_audit" in path.parts or "__pycache__" in path.parts:
            continue
        text = path.read_text()
        try:
            tree = ast.parse(text)
        except SyntaxError:
            continue
        aliases = dict(classes)
        for n in ast.walk(tree):
            if isinstance(n, ast.ImportFrom) and (n.module or "").startswith("app.db"):
                for a in n.names:
                    if a.name in classes:
                        aliases[a.asname or a.name] = classes[a.name]
        parents = {}
        for n in ast.walk(tree):
            for child in ast.iter_child_nodes(n):
                parents[child] = n
        seen = set()
        for n in ast.walk(tree):
            name = aliases.get(n.id) if isinstance(n, ast.Name) else None
            if isinstance(n, ast.Constant) and isinstance(n.value, str):
                matched = [x for x in names if re.search(r"(?<![A-Za-z0-9_])" + re.escape(x) + r"(?![A-Za-z0-9_])", n.value)]
            else:
                matched = [name] if name else []
            for table in matched:
                if table not in names:
                    continue
                context = n
                function = "<module>"
                while context in parents:
                    context = parents[context]
                    if isinstance(context, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        function = context.name
                        break
                key = (table, n.lineno, function)
                if key in seen:
                    continue
                seen.add(key)
                access = "Symbolic string reference" if isinstance(n, ast.Constant) else "ORM reference"
                context_node = n
                while context_node in parents:
                    parent = parents[context_node]
                    if isinstance(parent, ast.Call):
                        called = (parent.func.id if isinstance(parent.func, ast.Name) else
                                  parent.func.attr if isinstance(parent.func, ast.Attribute) else "")
                        if parent.func is n and isinstance(n, ast.Name):
                            access = "INSERT constructor"
                            break
                        if called in ("select", "get", "query", "update", "delete", "insert"):
                            access = {"get": "SELECT", "query": "SELECT"}.get(called, called.upper()) + " expression"
                            break
                    if isinstance(parent, ast.stmt):
                        break
                    context_node = parent
                if isinstance(n, ast.Constant) and isinstance(n.value, str):
                    sql_ops = sorted(set(re.findall(
                        r"\b(SELECT|INSERT|UPDATE|DELETE|LOCK|ALTER|CREATE|DROP)\b", n.value, re.I)))
                    if sql_ops:
                        access = "SQL " + "/".join(s.upper() for s in sql_ops)
                relative = str(path.relative_to(ROOT))
                category = ("model" if "/app/db/" in relative else
                            "test" if "/tests/" in relative or "/test" in relative else
                            "operator/tool" if relative.startswith("scripts/") or "/app/" in relative and not any(
                                f"/app/{part}/" in relative for part in ("services", "api", "repositories", "core", "schemas")
                            ) else "runtime source")
                evidence[table].append({"location": ref(path, n.lineno), "function": function,
                                        "category": category, "access": access})
    return evidence


def live_catalog():
    """Only configured, independently fingerprinted development database."""
    result = {"available": False, "environment": "configured development database",
              "observation_utc": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    try:
        from sqlalchemy import create_engine, text
        from sqlalchemy.engine import make_url
        from sqlalchemy.pool import NullPool
        if os.environ.get("APP_ENV", "development") != "development":
            result["blocked_reason"] = "APP_ENV is not development; no connection attempted."
            return result
        url = os.environ.get("DATABASE_URL")
        if not url:
            result["blocked_reason"] = "DATABASE_URL is unavailable; no other environment attempted."
            return result
        expected = json.loads((ROOT / "scripts/development-database.json").read_text())
        parsed = make_url(url)
        if (parsed.host, parsed.port or 5432, parsed.database) != (
            expected["host"], expected["port"], expected["database"]
        ):
            result["blocked_reason"] = "Configured target differs from the approved development fingerprint; not connected."
            return result
        parsed = parsed.set(drivername="postgresql+psycopg")
        engine = create_engine(parsed, hide_parameters=True, poolclass=NullPool,
                               connect_args={"connect_timeout": 10,
                                             "options": "-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=1000"})
        try:
            with engine.connect() as conn:
                with conn.begin():
                    conn.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
                    conn.execute(text("SET LOCAL statement_timeout = '15s'"))
                    conn.execute(text("SET LOCAL lock_timeout = '1s'"))
                    cluster = conn.execute(text("SELECT system_identifier::text FROM pg_control_system()")).scalar_one()
                    oid = conn.execute(text("SELECT oid FROM pg_database WHERE datname=current_database()")).scalar_one()
                    if str(cluster) != expected["cluster"] or oid != expected["oid"]:
                        result["blocked_reason"] = "Development physical fingerprint did not match; catalog collection refused."
                        return result
                    result["target_verified"] = True
                    result["transaction_read_only"] = conn.execute(text("SHOW transaction_read_only")).scalar_one()
                    result["server_version"] = conn.execute(text("SHOW server_version")).scalar_one()
                    result["server_observation_utc"] = str(conn.execute(text("SELECT clock_timestamp()")).scalar_one())
                    result["stats"] = dict(conn.execute(text("""
                        SELECT stats_reset, xact_commit, xact_rollback
                        FROM pg_stat_database WHERE datname=current_database()
                    """)).mappings().one())
                    result["objects"] = [dict(r) for r in conn.execute(text("""
                        SELECT n.nspname AS schema, c.relname AS name, c.relkind AS kind,
                          c.relispartition AS is_partition, c.reltuples AS planner_rows,
                          pg_total_relation_size(c.oid) AS total_bytes,
                          s.n_live_tup AS estimated_live_rows, s.n_dead_tup AS estimated_dead_rows,
                          s.seq_scan, s.idx_scan, s.n_tup_ins, s.n_tup_upd, s.n_tup_del,
                          s.last_analyze, s.last_autoanalyze,
                          e.extname AS extension
                        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                        LEFT JOIN pg_stat_all_tables s ON s.relid=c.oid
                        LEFT JOIN pg_depend d ON d.classid='pg_class'::regclass
                          AND d.objid=c.oid AND d.deptype='e'
                        LEFT JOIN pg_extension e ON e.oid=d.refobjid
                        WHERE n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
                          AND c.relkind IN ('r','p','v','m','f')
                        ORDER BY n.nspname,c.relname
                    """)).mappings()]
                    result["foreign_keys"] = [dict(r) for r in conn.execute(text("""
                        SELECT ns.nspname AS schema, c.relname AS source, co.conname AS name,
                          nt.nspname AS target_schema, t.relname AS target,
                          pg_get_constraintdef(co.oid) AS definition
                        FROM pg_constraint co JOIN pg_class c ON c.oid=co.conrelid
                        JOIN pg_namespace ns ON ns.oid=c.relnamespace
                        JOIN pg_class t ON t.oid=co.confrelid
                        JOIN pg_namespace nt ON nt.oid=t.relnamespace
                        WHERE co.contype='f' AND ns.nspname !~ '^pg_' AND ns.nspname<>'information_schema'
                        ORDER BY ns.nspname,c.relname,co.conname
                    """)).mappings()]
                    result["triggers"] = [dict(r) for r in conn.execute(text("""
                        SELECT n.nspname AS schema,c.relname AS table,t.tgname AS trigger,
                          p.proname AS function,t.tgenabled AS enabled
                        FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
                        JOIN pg_namespace n ON n.oid=c.relnamespace
                        JOIN pg_proc p ON p.oid=t.tgfoid
                        WHERE NOT t.tgisinternal AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
                        ORDER BY n.nspname,c.relname,t.tgname
                    """)).mappings()]
                    result["view_dependencies"] = [dict(r) for r in conn.execute(text("""
                        SELECT DISTINCT nv.nspname AS view_schema,v.relname AS view_name,
                          nt.nspname AS target_schema,t.relname AS target
                        FROM pg_rewrite rw JOIN pg_class v ON v.oid=rw.ev_class
                        JOIN pg_namespace nv ON nv.oid=v.relnamespace
                        JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=rw.oid
                        JOIN pg_class t ON t.oid=d.refobjid
                        JOIN pg_namespace nt ON nt.oid=t.relnamespace
                        WHERE v.relkind IN ('v','m') AND nv.nspname !~ '^pg_'
                          AND nv.nspname<>'information_schema' AND v.oid<>t.oid
                        ORDER BY 1,2,3,4
                    """)).mappings()]
                    result["sequences"] = [dict(r) for r in conn.execute(text("""
                        SELECT n.nspname AS schema,c.relname AS name FROM pg_class c
                        JOIN pg_namespace n ON n.oid=c.relnamespace
                        WHERE c.relkind='S' AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
                        ORDER BY 1,2
                    """)).mappings()]
                    if any(o["schema"] == "public" and o["name"] == "alembic_version" for o in result["objects"]):
                        result["revisions"] = list(conn.execute(text("SELECT version_num FROM public.alembic_version")).scalars())
                    else:
                        result["revisions"] = []
                    result["available"] = True
        finally:
            engine.dispose()
    except Exception as error:
        # Never stringify exceptions: driver messages can disclose connection data.
        result["blocked_reason"] = f"Read-only metadata collection blocked ({type(error).__name__}); no fallback target attempted."
    return result


def main():
    tables, classes = source_inventory()
    migrations = migration_inventory()
    for name in migrations["current_tables"]:
        tables.setdefault(name, {"class": "", "definition": migrations["current_tables"][name]["evidence"],
                                 "registered": False, "columns": [], "fks": []})
    tables.setdefault("alembic_version", {"class": "", "definition": "artifacts/api-server/backend/alembic/env.py:15",
                                        "registered": False, "columns": ["version_num"], "fks": []})
    sources = sorted(set((BACKEND / "app").rglob("*.py")) | set((BACKEND / "alembic").rglob("*.py")))
    audit = {"source_revision": git("rev-parse", "HEAD"),
             "source_sha256": hashlib.sha256(b"".join(
                 str(p.relative_to(ROOT)).encode() + b"\0" + p.read_bytes() for p in sources)).hexdigest(),
             "source_files": len(sources), "tables": tables, "migrations": migrations,
             "references": references(tables, classes),
             "live": (json.loads((OUT / "metadata.json").read_text())["live"]
                      if "--reuse-catalog" in sys.argv else live_catalog())}
    (OUT / "metadata.json").write_text(json.dumps(audit, indent=2, default=str) + "\n")
    print(json.dumps({"source_revision": audit["source_revision"], "literal_models": len(classes),
                      "registered": sum(t["registered"] for t in tables.values()),
                      "migration_tables": len(migrations["current_tables"]), "heads": migrations["heads"],
                      "live": {k: v for k, v in audit["live"].items() if k in (
                          "available", "blocked_reason", "revisions", "transaction_read_only")},
                      "observed_objects": len(audit["live"].get("objects", []))}, indent=2))


if __name__ == "__main__":
    main()
