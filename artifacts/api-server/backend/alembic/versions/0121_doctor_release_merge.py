"""DDL-free join; does not authorize activation of staged features."""
revision = "0121_doctor_release_merge"
down_revision = ("0120_doctor_email_release", "0119_patient_mapping_merge")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    raise RuntimeError("Email ownership evidence must be retained.")
