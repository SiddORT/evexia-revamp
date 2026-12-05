"""Consolidate Stellergo into two retained feature tables.

Prepared only: applying includes staged scheduling/shipping/Abroad ancestry.
No activation target change, file moves, deletion, worker or clinical defaults.
Historical migration source is deliberately unchanged.
"""
import hashlib
import json
import uuid
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = "0132_stellergo_library"
down_revision = "0131_it_abroad_letter"
branch_labels = depends_on = None
_NAMESPACE = uuid.UUID("2611a026-81db-463c-bfdc-ec337abda995")


def _digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                                     ensure_ascii=False).encode()).hexdigest()


def _photo(asset):
    return dict(id=str(asset["id"]), key=asset["key"], size=asset["size"],
                checksum=asset["checksum"], content_type=asset["content_type"],
                state="verified", uploader_id=str(asset["uploader_id"]),
                provenance="legacy_verified_upload")


def upgrade():
    connection = op.get_bind()
    # Alembic normally supplies a transaction. Locks prevent concurrent writes
    # from escaping the preservation inventory during a separately approved run.
    op.execute("LOCK TABLE stellergo_templates, stellergo_revisions, stellergo_assets, stellergo_save_receipts IN ACCESS EXCLUSIVE MODE")
    op.rename_table("stellergo_templates", "stellergo_legacy_templates")
    # Names are schema-wide even after a table rename.
    op.execute("ALTER TABLE stellergo_legacy_templates RENAME CONSTRAINT stellergo_templates_pkey TO stellergo_legacy_templates_pkey")
    op.execute("ALTER TABLE stellergo_legacy_templates RENAME CONSTRAINT stellergo_version TO stellergo_legacy_version")
    op.execute("ALTER TABLE stellergo_legacy_templates RENAME CONSTRAINT stellergo_snapshot_identity TO stellergo_legacy_snapshot_identity")
    op.create_table("stellergo_allergens",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("snapshot", pg.JSONB(), nullable=False),
        sa.CheckConstraint("revision > 0", name="stellergo_allergen_revision"))
    templates = op.create_table("stellergo_templates",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("version", sa.Integer(), primary_key=True),
        sa.Column("snapshot", pg.JSONB(), nullable=False),
        sa.Column("source_digest", sa.String(64), nullable=False),
        sa.Column("request_ids", pg.ARRAY(pg.UUID(as_uuid=True)), nullable=False),
        sa.Column("receipts", pg.JSONB(), nullable=False),
        sa.Column("pdf", pg.JSONB(), nullable=False),
        sa.CheckConstraint("version > 0", name="stellergo_version"),
        sa.CheckConstraint("snapshot->>'id' = id::text AND (snapshot->>'version')::integer = version",
                           name="stellergo_snapshot_identity"),
        sa.CheckConstraint("source_digest ~ '^[0-9a-f]{64}$'", name="stellergo_source_digest"))
    allergens = sa.table("stellergo_allergens", sa.column("id", pg.UUID()), sa.column("revision", sa.Integer()),
                        sa.column("name", sa.String()), sa.column("snapshot", pg.JSONB()))
    # One logical-template at a time. No cross-template name/photo deduplication.
    for latest in connection.execute(sa.text("SELECT id,version,snapshot FROM stellergo_legacy_templates ORDER BY id")).mappings():
        template_id = latest["id"]
        assets = {str(a["id"]): a for a in connection.execute(sa.text(
            "SELECT * FROM stellergo_assets WHERE template_id=:id"), {"id": template_id}).mappings()}
        versions = {r["version"]: r for r in connection.execute(sa.text(
            "SELECT id,version,snapshot FROM stellergo_revisions WHERE template_id=:id ORDER BY version"),
            {"id": template_id}).mappings()}
        if latest["version"] in versions and versions[latest["version"]]["snapshot"] != latest["snapshot"]:
            raise RuntimeError("Stellergo latest/revision mismatch; preservation requires explicit review")
        if latest["version"] not in versions:
            versions[latest["version"]] = dict(id=None, version=latest["version"], snapshot=latest["snapshot"])
        if max(versions) != latest["version"]:
            raise RuntimeError("Stellergo latest version disagrees with retained history")
        receipts = {}
        for receipt in connection.execute(sa.text(
                "SELECT * FROM stellergo_save_receipts WHERE template_id=:id ORDER BY id"),
                {"id": template_id}).mappings():
            version = receipt["snapshot"].get("version")
            if version not in versions or receipt["snapshot"] != versions[version]["snapshot"]:
                raise RuntimeError("Stellergo receipt/snapshot mismatch; preservation requires explicit review")
            receipts.setdefault(version, []).append(dict(id=str(receipt["id"]),
                actor_id=str(receipt["actor_id"]), digest=receipt["digest"], snapshot=receipt["snapshot"]))
        catalogue = {}
        for version, retained in sorted(versions.items()):
            snapshot = json.loads(json.dumps(retained["snapshot"]))
            if snapshot["id"] != str(template_id) or snapshot["version"] != version:
                raise RuntimeError("Stellergo historical identity mismatch")
            if retained["id"]:
                snapshot["legacy_revision_id"] = str(retained["id"])
            for item in snapshot["items"]:
                asset = assets.get(item["photo_id"])
                if not asset:
                    raise RuntimeError("Stellergo historical photograph metadata missing")
                # Only the explicit existing row identity connects versions.
                allergen_id = uuid.uuid5(_NAMESPACE, f"{template_id}:row:{item['id']}")
                item.update(id=str(allergen_id), revision=1, photo=_photo(asset),
                            source_kind="legacy_snapshot")
                previous = catalogue.get(allergen_id)
                photos = {p["id"]: p for p in previous["photos"]} if previous else {}
                photos[item["photo_id"]] = item["photo"]
                catalogue[allergen_id] = dict(id=str(allergen_id), revision=1,
                    name=f"Imported row {len(catalogue) + 1}" if previous is None else previous["name"],
                    texts=item["texts"], photo=item["photo"], photos=list(photos.values()),
                    created_at=snapshot["created_at"], updated_at=snapshot["updated_at"])
            evidence = receipts.get(version, [])
            connection.execute(templates.insert().values(id=template_id, version=version,
                snapshot=snapshot, source_digest=_digest(snapshot), pdf=dict(status="pending"),
                request_ids=[uuid.UUID(r["id"]) for r in evidence], receipts=evidence))
        for allergen_id, snapshot in catalogue.items():
            connection.execute(allergens.insert().values(id=allergen_id, revision=1,
                               name=snapshot["name"], snapshot=snapshot))
    # Retain unreferenced draft/replaced uploads too, including scopes without a
    # complete template. No file is moved or garbage-collected.
    for asset in connection.execute(sa.text("SELECT * FROM stellergo_assets ORDER BY id")).mappings():
        photo = _photo(asset)
        if connection.scalar(sa.text(
                "SELECT EXISTS(SELECT 1 FROM stellergo_allergens WHERE snapshot->'photos' @> CAST(:photo AS jsonb))"),
                {"photo": json.dumps([{"id": photo["id"]}])}):
            continue
        allergen_id = uuid.uuid5(_NAMESPACE, f"retained-photo:{asset['id']}")
        snapshot = dict(id=str(allergen_id), revision=1, name=f"Retained photograph {asset['id']}",
                        texts={}, photo=photo, photos=[photo], created_at="", updated_at="")
        connection.execute(allergens.insert().values(id=allergen_id, revision=1,
                           name=snapshot["name"], snapshot=snapshot))
    # Exact evidence inventory before retiring the redundant relations.
    old_receipts = connection.scalar(sa.text("SELECT count(*) FROM stellergo_save_receipts"))
    new_receipts = connection.scalar(sa.text("SELECT coalesce(sum(jsonb_array_length(receipts)),0) FROM stellergo_templates"))
    old_assets = connection.scalar(sa.text("SELECT count(*) FROM stellergo_assets"))
    retained_assets = connection.scalar(sa.text("""
        SELECT count(DISTINCT p->>'id') FROM stellergo_allergens,
        LATERAL jsonb_array_elements(snapshot->'photos') p
    """))
    old_versions = connection.scalar(sa.text("""
        SELECT count(*) FROM (SELECT template_id,version FROM stellergo_revisions
        UNION SELECT id,version FROM stellergo_legacy_templates) v
    """))
    if (old_receipts != new_receipts or old_assets != retained_assets or old_versions !=
            connection.scalar(sa.text("SELECT count(*) FROM stellergo_templates"))):
        raise RuntimeError("Stellergo preservation inventory mismatch")
    op.drop_table("stellergo_save_receipts")
    op.drop_table("stellergo_revisions")
    op.drop_table("stellergo_assets")
    op.drop_table("stellergo_legacy_templates")
    op.execute("DROP FUNCTION stellergo_retained_guard()")
    op.create_index("ix_stellergo_request_ids", "stellergo_templates", ["request_ids"], postgresql_using="gin")
    op.execute(_GUARDS)


_GUARDS = r"""
CREATE FUNCTION stellergo_version_guard_fn() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receipt jsonb; request uuid; seen uuid[] := '{}';
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') THEN
    RAISE EXCEPTION 'Stellergo retained versions cannot be removed';
  END IF;
  IF TG_OP='UPDATE' THEN
    IF (to_jsonb(NEW)-'pdf') IS DISTINCT FROM (to_jsonb(OLD)-'pdf')
       OR OLD.pdf->>'status'='ready' THEN
      RAISE EXCEPTION 'Stellergo saved content and ready PDF are immutable';
    END IF;
  ELSE
    IF NEW.pdf <> '{"status":"pending"}'::jsonb THEN
      RAISE EXCEPTION 'New versions start PDF pending';
    END IF;
    -- Serialize successful-save identity admission, including different logical
    -- templates. Evidence lives ONLY in this version table, not a third ledger.
    PERFORM pg_advisory_xact_lock(1803, 2);
    FOR receipt IN SELECT * FROM jsonb_array_elements(NEW.receipts) LOOP
      request := (receipt->>'id')::uuid;
      IF request=ANY(seen) OR NOT request=ANY(NEW.request_ids)
         OR receipt->>'digest' !~ '^[0-9a-f]{64}$'
         OR (receipt->>'actor_id')::uuid IS NULL
         OR jsonb_typeof(receipt->'snapshot') IS DISTINCT FROM 'object'
         OR receipt->'snapshot'->>'id' IS DISTINCT FROM NEW.id::text
         OR (receipt->'snapshot'->>'version')::integer IS DISTINCT FROM NEW.version THEN
        RAISE EXCEPTION 'Invalid Stellergo successful-save evidence';
      END IF;
      seen := array_append(seen,request);
    END LOOP;
    IF cardinality(seen) = 0 OR cardinality(seen) <> cardinality(NEW.request_ids)
       OR EXISTS(SELECT 1 FROM stellergo_templates WHERE request_ids && NEW.request_ids) THEN
      RAISE EXCEPTION 'Stellergo save request identity already retained';
    END IF;
  END IF;
  IF NEW.pdf->>'status' IS NULL OR NEW.pdf->>'status' NOT IN ('pending','failed','ready') THEN
    RAISE EXCEPTION 'Invalid Stellergo PDF state';
  END IF;
  IF NEW.pdf->>'status'='ready' AND (
      NEW.pdf->>'key' IS NULL OR NEW.pdf->>'key' IS DISTINCT FROM
        ('stellergo/templates/'||NEW.id::text||'/versions/'||NEW.version::text||'/pdf/'||
         substring(NEW.pdf->>'key' from '([0-9a-f-]{36}[.]pdf)$'))
      OR NEW.pdf->>'key' !~ '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]pdf$'
      OR NEW.pdf->>'checksum' IS NULL OR NEW.pdf->>'checksum' !~ '^[0-9a-f]{64}$'
      OR COALESCE((NEW.pdf->>'size')::integer,0) NOT BETWEEN 1 AND 10485760
      OR NEW.pdf->>'source_digest' IS DISTINCT FROM NEW.source_digest
      OR NEW.pdf->>'renderer' IS DISTINCT FROM 'stellergo-a4-v1'
      OR NEW.pdf->>'content_type' IS DISTINCT FROM 'application/pdf'
      OR NEW.pdf->>'saved_at' IS NULL) THEN
    RAISE EXCEPTION 'Incomplete Stellergo PDF custody metadata';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stellergo_version_guard BEFORE INSERT OR UPDATE OR DELETE ON stellergo_templates
FOR EACH ROW EXECUTE FUNCTION stellergo_version_guard_fn();
CREATE TRIGGER stellergo_version_no_truncate BEFORE TRUNCATE ON stellergo_templates
FOR EACH STATEMENT EXECUTE FUNCTION stellergo_version_guard_fn();

CREATE FUNCTION stellergo_library_guard_fn() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE photo jsonb;
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') THEN
    RAISE EXCEPTION 'Stellergo library and historical photographs cannot be removed';
  END IF;
  IF NEW.snapshot->>'id' IS DISTINCT FROM NEW.id::text
     OR (NEW.snapshot->>'revision')::integer IS DISTINCT FROM NEW.revision
     OR NEW.snapshot->>'name' IS DISTINCT FROM NEW.name THEN
    RAISE EXCEPTION 'Invalid Stellergo library identity';
  END IF;
  IF TG_OP='UPDATE' THEN
    IF NEW.revision <> OLD.revision+1 OR NEW.snapshot->>'created_at' IS DISTINCT FROM OLD.snapshot->>'created_at' THEN
      RAISE EXCEPTION 'Stellergo library requires optimistic revision';
    END IF;
    FOR photo IN SELECT * FROM jsonb_array_elements(OLD.snapshot->'photos') LOOP
      IF NOT (NEW.snapshot->'photos' @> jsonb_build_array(photo)) THEN
        RAISE EXCEPTION 'Historical Stellergo photographs must be retained';
      END IF;
    END LOOP;
  END IF;
  IF NEW.snapshot->'photo' <> 'null'::jsonb
     AND NOT (NEW.snapshot->'photos' @> jsonb_build_array(NEW.snapshot->'photo')) THEN
    RAISE EXCEPTION 'Current photograph must have retained metadata';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stellergo_library_guard BEFORE INSERT OR UPDATE OR DELETE ON stellergo_allergens
FOR EACH ROW EXECUTE FUNCTION stellergo_library_guard_fn();
CREATE TRIGGER stellergo_library_no_truncate BEFORE TRUNCATE ON stellergo_allergens
FOR EACH STATEMENT EXECUTE FUNCTION stellergo_library_guard_fn();
"""


def downgrade():
    raise RuntimeError("Stellergo saved snapshots, save evidence and retained files must not be discarded.")
