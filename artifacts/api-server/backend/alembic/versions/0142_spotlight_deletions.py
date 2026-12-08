"""Append-only Doctor testimonial deletion records; original rows stay immutable.

Branching from 0137_spotlight_revisions_downloads so Spotlight revisions and
deletions can be activated without pulling in unrelated staged branches.
"""
from alembic import op

revision = "0142_spotlight_deletions"
down_revision = "0137_spotlight_revisions_downloads"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    CREATE TABLE spotlight_deletions (
      testimonial_id uuid PRIMARY KEY REFERENCES doctor_testimonials(id),
      deleted_by uuid NOT NULL REFERENCES users(id),
      doctor_id uuid NOT NULL REFERENCES doctor_directory(id),
      deleted_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE FUNCTION spotlight_deletion_binding() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE t doctor_testimonials;
    BEGIN
      SELECT * INTO STRICT t FROM doctor_testimonials WHERE id=NEW.testimonial_id FOR UPDATE;
      IF NEW.deleted_by <> t.creator_id OR NEW.doctor_id <> t.doctor_id THEN
        RAISE EXCEPTION 'Invalid testimonial deletion actor';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER spotlight_deletion_binding BEFORE INSERT ON spotlight_deletions
      FOR EACH ROW EXECUTE FUNCTION spotlight_deletion_binding();
    CREATE TRIGGER spotlight_deletions_immutable BEFORE UPDATE OR DELETE ON spotlight_deletions
      FOR EACH ROW EXECUTE FUNCTION doctor_spotlight_immutable();
    CREATE TRIGGER spotlight_deletions_no_truncate BEFORE TRUNCATE ON spotlight_deletions
      FOR EACH STATEMENT EXECUTE FUNCTION doctor_spotlight_immutable();
    """)


def downgrade():
    raise RuntimeError("Testimonial deletion evidence requires a reviewed preservation plan.")
