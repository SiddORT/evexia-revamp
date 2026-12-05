"""Private hash comparisons and read-only catalog guards for the fixed transition."""
import hashlib
import json

from . import EVENTS, NEW_TABLES, SEED_IDS, require

# Canonical projection for THIS operator's recovery receipt, not a replacement
# for production/fresh-install catalog evidence or a PostgreSQL-major override.
CATALOG_QUERIES = (
    """SELECT n.nspname,c.relname,c.relkind,c.relpersistence,c.relrowsecurity,c.relforcerowsecurity,
              c.relreplident,c.reloptions
       FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY 1,2""",
    """SELECT n.nspname,c.relname,a.attname,format_type(a.atttypid,a.atttypmod),
              a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)
       FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace
       LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
         AND a.attnum>0 AND NOT a.attisdropped ORDER BY 1,2,a.attnum""",
    """SELECT n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid),k.convalidated
       FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY 1,2,3""",
    """SELECT n.nspname,c.relname,pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready
       FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY 1,2""",
    """SELECT n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid),t.tgenabled
       FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
         AND NOT t.tgisinternal ORDER BY 1,2,3""",
    """SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),
              pg_get_functiondef(p.oid)
       FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
         AND p.prokind IN ('f','p','w') ORDER BY 1,2,3""",
    """SELECT n.nspname,t.typname,t.typtype,format_type(t.typbasetype,t.typtypmod),
              t.typnotnull,t.typdefault
       FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY 1,2""",
    """SELECT n.nspname,c.relname,p.polname,p.polpermissive,p.polcmd,
              pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid)
       FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY 1,2,3""",
    """SELECT n.nspname,c.relname,r.rulename,pg_get_ruledef(r.oid)
       FROM pg_rewrite r JOIN pg_class c ON c.oid=r.ev_class
       JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY 1,2,3""",
    """SELECT e.extname,e.extversion,n.nspname FROM pg_extension e
       JOIN pg_namespace n ON n.oid=e.extnamespace ORDER BY 1""",
)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, default=str,
                                    separators=(",", ":")).encode()).hexdigest()


def catalog_digest(raw):
    return digest([raw.execute(query).fetchall() for query in CATALOG_QUERIES])


def tables(raw):
    return raw.execute("""
        SELECT schemaname,tablename FROM pg_tables
        WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema' ORDER BY 1,2
    """).fetchall()


def sequences_digest(raw):
    from psycopg import sql
    sequences = raw.execute("""
        SELECT n.nspname,c.relname,format_type(s.seqtypid,NULL),s.seqstart,s.seqincrement,
               s.seqmax,s.seqmin,s.seqcache,s.seqcycle
        FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' ORDER BY 1,2
    """).fetchall()
    return digest([(definition, raw.execute(
        sql.SQL("SELECT last_value,is_called FROM {}").format(
            sql.Identifier(definition[0], definition[1]))).fetchone())
        for definition in sequences])


def inventory(raw, *, after=False):
    """Hash every old row/column; subtract only explicit, verified additions."""
    from psycopg import sql
    result = {}
    for schema, table in tables(raw):
        if after and schema == "public" and table in NEW_TABLES:
            continue
        expression, where, parameters = sql.SQL("to_jsonb(t)::text"), sql.SQL(""), ()
        if after and schema == "public" and table == "inventory_finished_units":
            expression = sql.SQL("(to_jsonb(t)-'source_kind'-'registered_at')::text")
        if after and schema == "public" and table == "email_templates":
            where = sql.SQL(" WHERE id::text NOT IN (%s,%s)")
            parameters = SEED_IDS
        query = sql.SQL("SELECT {} FROM {} t{} ORDER BY 1").format(
            expression, sql.Identifier(schema, table), where)
        count, hash_ = 0, hashlib.sha256()
        with raw.cursor(name="scheduling_activation_inventory") as cursor:
            cursor.execute(query, parameters)
            for row in cursor:
                hash_.update(row[0].encode() + b"\n")
                count += 1
        result[f"{schema}.{table}"] = {"rows": count, "sha256": hash_.hexdigest()}
    return result


def document_fingerprint(connection):
    from app.services.immunotherapy_document_schema import verified_kinds
    require(verified_kinds(connection), "RECOGNIZED_EXISTING_DOCUMENT_KINDS_REQUIRED")
    raw = connection.connection.driver_connection
    # Entire relevant table catalog, not just the presence of the discriminator.
    return digest([
        raw.execute("""
            SELECT table_name,column_name,data_type,character_maximum_length,
                   is_nullable,column_default FROM information_schema.columns
            WHERE table_schema='public' AND table_name IN ('imm_label_states','imm_document_objects')
            ORDER BY table_name,ordinal_position
        """).fetchall(),
        raw.execute("""
            SELECT conrelid::regclass::text,conname,pg_get_constraintdef(oid),convalidated
            FROM pg_constraint WHERE conrelid IN (
                'public.imm_label_states'::regclass,'public.imm_document_objects'::regclass)
            ORDER BY 1,2
        """).fetchall(),
        raw.execute("""
            SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public'
            AND tablename IN ('imm_label_states','imm_document_objects') ORDER BY 1,2
        """).fetchall(),
    ])


def predecessor(raw):
    require(not raw.execute(
        "SELECT 1 FROM pg_class WHERE relname=ANY(%s)", (sorted(NEW_TABLES),)
    ).fetchone(), "PARTIAL_SUCCESSOR_OBJECTS_REQUIRE_REVIEW")
    require(not raw.execute("""
        SELECT 1 FROM information_schema.columns WHERE table_schema='public'
        AND table_name='inventory_finished_units'
        AND column_name IN ('registered_at','source_kind')
    """).fetchone(), "PARTIAL_FINISHED_ORIGIN_COLUMNS_REQUIRE_REVIEW")
    require(not raw.execute("""
        SELECT 1 FROM public.email_templates
        WHERE id::text IN (%s,%s) OR event_key IN (%s,%s) LIMIT 1
    """, (*SEED_IDS, *EVENTS)).fetchone(), "SCHEDULING_TEMPLATE_COLLISION")
    require(raw.execute("SELECT count(*) FROM pg_largeobject_metadata").fetchone()[0] == 0,
            "LARGE_OBJECT_RECOVERY_REQUIRES_SEPARATE_REVIEW")


def postconditions(connection, before, before_sequences, documents, seeds):
    raw = connection.connection.driver_connection
    after = inventory(raw, after=True)
    # Revision changes are checked independently; every other predecessor table
    # remains covered, including auth, notification evidence and prior templates.
    require({k: v for k, v in before.items() if k != "public.alembic_version"}
            == {k: v for k, v in after.items() if k != "public.alembic_version"},
            "PREDECESSOR_DATA_CHANGED_OUTSIDE_APPROVAL")
    require(sequences_digest(raw) == before_sequences, "SEQUENCE_STATE_CHANGED")
    require(document_fingerprint(connection) == documents, "DOCUMENT_GENERATION_CHANGED")
    for name in sorted(NEW_TABLES):
        from psycopg import sql
        require(not raw.execute(sql.SQL("SELECT EXISTS(SELECT 1 FROM {})").format(
            sql.Identifier("public", name))).fetchone()[0], "NEW_EVIDENCE_TABLE_NOT_EMPTY")
    require(not raw.execute("""
        SELECT 1 FROM public.inventory_finished_units
        WHERE source_kind IS DISTINCT FROM 'return' OR registered_at IS NOT NULL LIMIT 1
    """).fetchone(), "FINISHED_UNIT_ADDITIONS_DIFFER")
    for event, seed in seeds.items():
        row = raw.execute("""
            SELECT id::text,name,description,subject,html,text,event_key,version,provenance,created_by
            FROM public.email_templates WHERE id::text=%s
        """, (seed["id"],)).fetchone()
        require(row == (seed["id"], seed["name"], seed["description"], seed["subject"],
                        seed["html"], seed["text"], event, 1, "migration_seed", None),
                "SCHEDULING_DEFAULT_ASSIGNMENT_DIFFERS")
