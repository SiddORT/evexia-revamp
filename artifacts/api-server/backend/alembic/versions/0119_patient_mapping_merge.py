"""DDL-free staged ancestry join; main target does not activate staged work."""
revision = "0119_patient_mapping_merge"
down_revision = ("0118_patient_doctor_mapping", "0119_doctor_staged_merge")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    raise RuntimeError("Patient assignment evidence must be retained.")
