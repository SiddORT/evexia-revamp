"""Recognize only the reviewed multi-kind extension, never install it on read."""
import re
from sqlalchemy import inspect, text


def _expression(value):
    value = re.sub(r"::(?:character varying|text)(?:\[\])?", "", value)
    return re.sub(r"[\s()\"]", "", value)


def verified_kinds(connection, *, shipping=False, abroad=False):
    """A partial/manual ALTER is not proof of independent retained state."""
    inspector = inspect(connection)
    generations = set()
    for table in ("imm_label_states", "imm_document_objects"):
        columns = {column["name"]: column for column in inspector.get_columns(table, schema="public")}
        column = columns.get("kind")
        if (not column or column["nullable"] or str(column["type"]) != "VARCHAR(24)"
                or _expression(column.get("default") or "") != "'box-labels'"):
            return False
        checks = {check["name"]: check for check in inspector.get_check_constraints(table, schema="public")}
        check = checks.get(f"{table}_kind")
        expected = {"kind=ANYARRAY['box-labels','bottle-labels','shipping-address','abroad-letter']"}
        if not abroad:
            expected.add("kind=ANYARRAY['box-labels','bottle-labels','shipping-address']")
        if not shipping and not abroad:
            expected.add("kind=ANYARRAY['box-labels','bottle-labels']")
        if not check or _expression(check["sqltext"]) not in expected:
            return False
        generations.add(_expression(check["sqltext"]))
    if len(generations) != 1:
        return False
    if inspector.get_pk_constraint("imm_label_states", schema="public")["constrained_columns"] != ["order_id", "kind"]:
        return False
    indexes = {index["name"]: index for index in inspector.get_indexes("imm_document_objects", schema="public")}
    index = indexes.get("uq_imm_document_active")
    if (not index or not index["unique"] or index["column_names"] != ["order_id", "kind"]
            or _expression(str(index.get("dialect_options", {}).get("postgresql_where", ""))) != "state='active'"):
        return False
    return connection.scalar(text("""
        SELECT count(*) = 2 FROM pg_constraint
        WHERE conrelid IN ('imm_label_states'::regclass,'imm_document_objects'::regclass)
          AND conname IN ('imm_label_states_kind','imm_document_objects_kind')
          AND convalidated
    """)) is True
