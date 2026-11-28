"""Nullable current Doctor, retained owner and honest immutable baselines."""
import hmac
import uuid
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0118_patient_doctor_mapping"
down_revision = "0118_doctor_invitations"
branch_labels = depends_on = None


def upgrade():
    # Prepared source only. Never execute from a feature request or import.
    from app.core.config import get_settings
    from app.services.directory_crypto import DirectoryCrypto
    from app.services.directory_staging import _configuration_digest
    crypto = DirectoryCrypto(get_settings())
    bind = op.get_bind()
    op.execute("SET LOCAL lock_timeout='5s'")
    bind.execute(sa.text("LOCK TABLE directory_crypto_stage, patient_directory, patients, doctor_directory, mr_directory IN SHARE ROW EXCLUSIVE MODE"))
    stage = bind.execute(sa.text(
        "SELECT phase,configuration_digest,index_key_check FROM directory_crypto_stage WHERE id=1"
    )).one()
    if (stage.phase != "encrypted" or not stage.configuration_digest or not stage.index_key_check
            or not hmac.compare_digest(stage.configuration_digest, _configuration_digest(crypto))
            or not hmac.compare_digest(stage.index_key_check, crypto._index("configuration", ["index-key-check"]))):
        raise RuntimeError("Finish Directory maintenance and verify its configuration before adding Patient mapping history.")
    op.alter_column("patient_directory", "doctorId", existing_type=UUID(as_uuid=True), nullable=True)
    op.create_table("patient_assignment_events",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("patient_id", UUID(as_uuid=True), sa.ForeignKey("patient_directory.id"), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("actor_id", UUID(as_uuid=True), sa.ForeignKey("users.id")),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload_ciphertext", sa.Text, nullable=False),
        sa.CheckConstraint("kind IN ('baseline','initial','map','change','unmap','owner')", name="ck_patient_assignment_kind"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_patient_assignment_cipher"))
    op.create_index("ix_patient_assignment_timeline", "patient_assignment_events", ["patient_id", "recorded_at", "id"])
    last = None
    while True:
        rows = list(bind.execute(sa.text("""
            SELECT p.id,p.code,p.name_ciphertext,p."doctorId",i.assigned_mr_id,
                   d.name_ciphertext AS doctor_name,d."doctorNumber",
                   m.name_ciphertext AS mr_name,m."employeeCode"
            FROM patient_directory p JOIN patients i ON i.id=p.id
            LEFT JOIN doctor_directory d ON d.id=p."doctorId"
            LEFT JOIN mr_directory m ON m.id=i.assigned_mr_id
            WHERE CAST(:last AS uuid) IS NULL OR p.id > CAST(:last AS uuid)
            ORDER BY p.id LIMIT 200
        """), dict(last=str(last) if last else None)).mappings())
        if not rows:
            break
        for row in rows:
            event_id = uuid.uuid4()
            doctor = dict(id=str(row["doctorId"]), name=crypto.decrypt(
                "doctor_directory", row["doctorId"], "name", row["doctor_name"]),
                number=row["doctorNumber"]) if row["doctor_name"] else None
            mr = dict(id=str(row["assigned_mr_id"]), name=crypto.decrypt(
                "mr_directory", row["assigned_mr_id"], "name", row["mr_name"]),
                number=row["employeeCode"]) if row["mr_name"] else (
                    dict(id=str(row["assigned_mr_id"]), name="MR directory record unavailable", number="")
                    if row["assigned_mr_id"] else None)
            payload = dict(patient=dict(id=str(row["id"]), name=crypto.decrypt(
                "patient_directory", row["id"], "name", row["name_ciphertext"]), number=row["code"]),
                previousDoctor=None, newDoctor=doctor, previousMR=None, newMR=mr,
                actor=dict(id=None, name="Current-state baseline; original actor unknown"),
                reason="Original assignment date and reason unknown")
            bind.execute(sa.text("""
                INSERT INTO patient_assignment_events
                (id,patient_id,kind,actor_id,recorded_at,payload_ciphertext)
                VALUES (:id,:patient,'baseline',NULL,CURRENT_TIMESTAMP,:cipher)
            """), dict(id=event_id, patient=row["id"], cipher=crypto.encrypt_mapping(event_id, payload)))
        last = rows[-1]["id"]
    op.execute("CREATE TRIGGER patient_assignment_immutable BEFORE UPDATE OR DELETE ON patient_assignment_events FOR EACH ROW EXECUTE FUNCTION inventory_immutable()")
    op.execute("CREATE TRIGGER patient_assignment_no_truncate BEFORE TRUNCATE ON patient_assignment_events FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable()")


def downgrade():
    raise RuntimeError("Patient assignment evidence must be retained; use reviewed recovery.")
