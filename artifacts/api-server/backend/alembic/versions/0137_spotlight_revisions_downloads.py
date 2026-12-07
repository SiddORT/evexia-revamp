"""PREPARED ONLY: immutable editing and Doctor-owned download evidence.

Do not activate with an unrestricted upgrade-head. Review staged ancestors,
key custody, private media/scanner configuration and release boundaries first.
No historical content, consent or downloads are backfilled.
"""
from alembic import op

revision = "0137_spotlight_revisions_downloads"
down_revision = "0136_allergy_consent_merge"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    CREATE TABLE spotlight_revisions (
      id uuid PRIMARY KEY,
      testimonial_id uuid NOT NULL REFERENCES doctor_testimonials(id),
      version integer NOT NULL CHECK(version>0),
      category_id uuid NOT NULL REFERENCES product_categories(id),
      dosage varchar(2) NOT NULL CHECK(dosage IN ('PD','DD','B1','B2','B3','B4','B5','B6','B7','B8')),
      outcome varchar(10) NOT NULL CHECK(outcome IN ('Successful','Ongoing','Paused')),
      date date NOT NULL, rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
      before_image_id uuid REFERENCES doctor_testimonial_images(id),
      after_image_id uuid REFERENCES doctor_testimonial_images(id),
      payload_ciphertext text NOT NULL CHECK(payload_ciphertext LIKE 'v1:%'),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT uq_spotlight_revision_version UNIQUE(testimonial_id,version),
      CHECK(before_image_id IS NULL OR after_image_id IS NULL OR before_image_id<>after_image_id)
    );
    CREATE TABLE spotlight_edit_receipts (
      id uuid PRIMARY KEY,
      testimonial_id uuid NOT NULL REFERENCES doctor_testimonials(id),
      request_id uuid NOT NULL,
      payload_ciphertext text NOT NULL CHECK(payload_ciphertext LIKE 'v1:%'),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT uq_spotlight_edit_request UNIQUE(testimonial_id,request_id)
    );
    CREATE TABLE doctor_download_bindings (
      download_id uuid PRIMARY KEY REFERENCES download_logs(id),
      actor_id uuid NOT NULL REFERENCES users(id), operation_id uuid NOT NULL,
      testimonial_id uuid REFERENCES doctor_testimonials(id),
      revision_id uuid REFERENCES spotlight_revisions(id),
      disclosure_id uuid REFERENCES spotlight_disclosures(id),
      report_id uuid REFERENCES allergy_reports(id),
      authorization_digest varchar(64) NOT NULL CHECK(authorization_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT uq_doctor_download_operation UNIQUE(actor_id,operation_id),
      CHECK ((testimonial_id IS NOT NULL AND disclosure_id IS NOT NULL AND report_id IS NULL)
         OR (report_id IS NOT NULL AND testimonial_id IS NULL AND disclosure_id IS NULL AND revision_id IS NULL))
    );
    CREATE INDEX ix_doctor_download_bindings_testimonial_id ON doctor_download_bindings(testimonial_id);
    CREATE TABLE doctor_download_history_epoch (
      singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
      started_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO doctor_download_history_epoch(singleton) VALUES(true);
    CREATE FUNCTION spotlight_revision_binding() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE t doctor_testimonials; image_id uuid;
    BEGIN
      SELECT * INTO STRICT t FROM doctor_testimonials WHERE id=NEW.testimonial_id FOR UPDATE;
      IF NEW.version <> COALESCE((SELECT max(version) FROM spotlight_revisions
          WHERE testimonial_id=t.id),0)+1 THEN RAISE EXCEPTION 'Stale testimonial revision'; END IF;
      FOREACH image_id IN ARRAY ARRAY[NEW.before_image_id,NEW.after_image_id] LOOP
        PERFORM 1 FROM doctor_testimonial_images WHERE id=image_id FOR UPDATE;
        IF image_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM doctor_testimonial_images i WHERE i.id=image_id
            AND i.creator_id=t.creator_id AND i.doctor_id=t.doctor_id AND i.patient_id=t.patient_id
            AND i.state='verified' AND i.scanner_status='clean'
            AND (i.testimonial_id IS NULL OR i.testimonial_id=t.id)
            AND NOT EXISTS(SELECT 1 FROM spotlight_revisions r WHERE r.testimonial_id<>t.id
              AND (r.before_image_id=i.id OR r.after_image_id=i.id))
        ) THEN RAISE EXCEPTION 'Invalid revision media binding'; END IF;
      END LOOP;
      RETURN NEW;
    END $$;
    CREATE TRIGGER spotlight_revision_binding BEFORE INSERT ON spotlight_revisions
      FOR EACH ROW EXECUTE FUNCTION spotlight_revision_binding();
    CREATE FUNCTION spotlight_revision_media_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS(SELECT 1 FROM spotlight_revisions r
        WHERE r.before_image_id=OLD.id OR r.after_image_id=OLD.id) THEN
        RAISE EXCEPTION 'Historical revision media is immutable';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER spotlight_revision_media_guard BEFORE UPDATE ON doctor_testimonial_images
      FOR EACH ROW EXECUTE FUNCTION spotlight_revision_media_guard();
    CREATE FUNCTION doctor_download_binding_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NOT EXISTS(SELECT 1 FROM download_logs l WHERE l.id=NEW.download_id
        AND l.actor_id=NEW.actor_id AND l.initiation_id=NEW.operation_id
        AND l.kind='document' AND l.format='PDF' AND l.provenance='browser_reported'
        AND ((l.source='doctor_testimonial' AND NEW.testimonial_id IS NOT NULL)
          OR (l.source='doctor_allergy_report' AND NEW.report_id IS NOT NULL))) THEN
        RAISE EXCEPTION 'Download evidence mismatch';
      END IF;
      IF NEW.testimonial_id IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM doctor_testimonials t JOIN spotlight_disclosures d ON d.testimonial_id=t.id
        JOIN spotlight_presentations p ON p.testimonial_id=t.id AND p.disclosure_id=d.id
        WHERE t.id=NEW.testimonial_id AND t.creator_id=NEW.actor_id AND d.id=NEW.disclosure_id
          AND NEW.revision_id IS NOT DISTINCT FROM
            (SELECT id FROM spotlight_revisions r WHERE r.testimonial_id=t.id ORDER BY version DESC LIMIT 1)
          AND (NEW.revision_id IS NULL OR EXISTS(SELECT 1 FROM spotlight_revisions r
            WHERE r.id=NEW.revision_id AND r.testimonial_id=t.id))
      ) THEN RAISE EXCEPTION 'Download source mismatch'; END IF;
      IF NEW.report_id IS NOT NULL AND NOT EXISTS(
        SELECT 1 FROM allergy_reports r JOIN allergy_appointments a ON a.id=r.appointment_id
        WHERE r.id=NEW.report_id AND r.state='ready' AND a.doctor_user_id=NEW.actor_id
      ) THEN RAISE EXCEPTION 'Download report mismatch'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER doctor_download_binding_guard BEFORE INSERT ON doctor_download_bindings
      FOR EACH ROW EXECUTE FUNCTION doctor_download_binding_guard();
    """)
    for table in ("spotlight_revisions", "spotlight_edit_receipts", "doctor_download_bindings", "doctor_download_history_epoch"):
        op.execute(f"""
        CREATE TRIGGER {table}_immutable BEFORE UPDATE OR DELETE ON {table}
          FOR EACH ROW EXECUTE FUNCTION doctor_spotlight_immutable();
        CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table}
          FOR EACH STATEMENT EXECUTE FUNCTION doctor_spotlight_immutable();
        """)


def downgrade():
    raise RuntimeError("Authored revisions, consent and download evidence require a reviewed preservation plan.")
