"""Prepared, unapplied: private testimonial disclosures, consent and dedicated email.

No patient data backfill, historical permission inference or automatic sends.
Requires separately approved coordinated activation of its staged ancestors.
"""
from alembic import op

revision = "0135_testimonial_consent"
down_revision = "0134_spotlight_category_merge"
branch_labels = depends_on = None

# Frozen migration-owned protected-event inventory; do not import mutable ORM.
EVENTS = (
    ("e7e80000-0000-4000-8000-000000000001", "password_recovery"),
    ("e7e80000-0000-4000-8000-000000000002", "account_invitation"),
    ("e7e80000-0000-4000-8000-000000000003", "mr_invitation"),
    ("e7e80000-0000-4000-8000-000000000004", "mr_immunotherapy_placed"),
    ("e7e80000-0000-4000-8000-000000000005", "doctor_invitation"),
    ("e7e80000-0000-4000-8000-000000000006", "allergy_test_scheduled"),
    ("e7e80000-0000-4000-8000-000000000007", "allergy_test_confirmed"),
    ("e7e80000-0000-4000-8000-000000000008", "testimonial_marketing_consent"),
)


def upgrade():
    op.execute("""
    CREATE TABLE spotlight_disclosures (
      id uuid PRIMARY KEY,
      testimonial_id uuid NOT NULL REFERENCES doctor_testimonials(id),
      digest varchar(64) NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
      template_id varchar(20) NOT NULL CHECK (template_id IN ('clinical','editorial','feature','letter','quote','minimal')),
      payload_ciphertext text NOT NULL CONSTRAINT ck_spotlight_disclosure_cipher CHECK (payload_ciphertext LIKE 'v1:%'),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ix_spotlight_disclosures_testimonial_id ON spotlight_disclosures(testimonial_id);
    CREATE TABLE spotlight_presentations (
      testimonial_id uuid PRIMARY KEY REFERENCES doctor_testimonials(id),
      disclosure_id uuid NOT NULL REFERENCES spotlight_disclosures(id),
      status varchar(16) NOT NULL CONSTRAINT ck_spotlight_consent_status
        CHECK (status IN ('Not requested','Pending','Approved','Declined'))
    );
    CREATE TABLE spotlight_consent_batches (
      id uuid PRIMARY KEY, creator_id uuid NOT NULL REFERENCES users(id),
      request_id uuid NOT NULL, input_digest varchar(64) NOT NULL CHECK (input_digest ~ '^[0-9a-f]{64}$'),
      payload_ciphertext text NOT NULL CONSTRAINT ck_spotlight_batch_cipher CHECK (payload_ciphertext LIKE 'v1:%'),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT uq_spotlight_consent_batch UNIQUE(creator_id,request_id)
    );
    CREATE TABLE spotlight_consent_groups (
      id uuid PRIMARY KEY, batch_id uuid NOT NULL REFERENCES spotlight_consent_batches(id),
      creator_id uuid NOT NULL REFERENCES users(id),
      doctor_id uuid NOT NULL REFERENCES doctor_directory(id),
      patient_id uuid NOT NULL REFERENCES patient_directory(id),
      token_hash varchar(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
      recipient_index varchar(64) NOT NULL,
      email_attempt_id uuid NOT NULL UNIQUE REFERENCES email_attempts(id),
      expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      CHECK(expires_at > created_at AND expires_at <= created_at + interval '25 hours')
    );
    CREATE INDEX ix_spotlight_consent_groups_batch_id ON spotlight_consent_groups(batch_id);
    CREATE TABLE spotlight_consent_items (
      id uuid PRIMARY KEY, group_id uuid NOT NULL REFERENCES spotlight_consent_groups(id),
      testimonial_id uuid NOT NULL REFERENCES doctor_testimonials(id),
      disclosure_id uuid NOT NULL REFERENCES spotlight_disclosures(id),
      CONSTRAINT uq_spotlight_consent_item UNIQUE(group_id,testimonial_id)
    );
    CREATE INDEX ix_spotlight_consent_items_group_id ON spotlight_consent_items(group_id);
    CREATE INDEX ix_spotlight_consent_items_testimonial_id ON spotlight_consent_items(testimonial_id);
    CREATE TABLE spotlight_consent_decisions (
      id uuid PRIMARY KEY, item_id uuid NOT NULL UNIQUE REFERENCES spotlight_consent_items(id),
      request_id uuid NOT NULL, choice_digest varchar(64) NOT NULL CHECK (choice_digest ~ '^[0-9a-f]{64}$'),
      decision varchar(8) NOT NULL CONSTRAINT ck_spotlight_decision CHECK (decision IN ('Approved','Declined')),
      provenance varchar(32) NOT NULL CONSTRAINT ck_spotlight_respondent CHECK (provenance='emailed_link_response'),
      decided_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE spotlight_consent_events (
      id uuid PRIMARY KEY, testimonial_id uuid NOT NULL REFERENCES doctor_testimonials(id),
      group_id uuid REFERENCES spotlight_consent_groups(id), kind varchar(30) NOT NULL,
      detail varchar(500) NOT NULL, at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX ix_spotlight_consent_history ON spotlight_consent_events(testimonial_id,at,id);
    CREATE FUNCTION spotlight_consent_binding() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_TABLE_NAME = 'spotlight_presentations' THEN
        IF NOT EXISTS(SELECT 1 FROM spotlight_disclosures d WHERE d.id=NEW.disclosure_id
          AND d.testimonial_id=NEW.testimonial_id) THEN
          RAISE EXCEPTION 'Disclosure does not belong to testimonial';
        END IF;
      ELSIF TG_TABLE_NAME = 'spotlight_consent_items' THEN
        IF NOT EXISTS(SELECT 1 FROM spotlight_consent_groups g
          JOIN doctor_testimonials t ON t.id=NEW.testimonial_id
          JOIN spotlight_disclosures d ON d.id=NEW.disclosure_id AND d.testimonial_id=t.id
          JOIN spotlight_consent_batches b ON b.id=g.batch_id AND b.creator_id=g.creator_id
          JOIN email_attempts e ON e.id=g.email_attempt_id AND e.actor_id=g.creator_id
            AND e.purpose='testimonial_marketing_consent' AND e.portal='doctor'
          WHERE g.id=NEW.group_id AND t.creator_id=g.creator_id
            AND t.doctor_id=g.doctor_id AND t.patient_id=g.patient_id) THEN
          RAISE EXCEPTION 'Consent must bind one saved Patient and creating Doctor';
        END IF;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER spotlight_presentation_binding BEFORE INSERT OR UPDATE ON spotlight_presentations
      FOR EACH ROW EXECUTE FUNCTION spotlight_consent_binding();
    CREATE TRIGGER spotlight_consent_item_binding BEFORE INSERT ON spotlight_consent_items
      FOR EACH ROW EXECUTE FUNCTION spotlight_consent_binding();
    CREATE FUNCTION spotlight_consent_projection_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.status IN ('Approved','Declined') AND NOT EXISTS(
        SELECT 1 FROM spotlight_consent_decisions d
        JOIN spotlight_consent_items i ON i.id=d.item_id
        WHERE i.testimonial_id=NEW.testimonial_id AND i.disclosure_id=NEW.disclosure_id
          AND d.decision=NEW.status
          AND i.group_id=(SELECT g.id FROM spotlight_consent_groups g
            JOIN spotlight_consent_items latest ON latest.group_id=g.id
            WHERE latest.testimonial_id=NEW.testimonial_id AND latest.disclosure_id=NEW.disclosure_id
            ORDER BY g.created_at DESC,g.id DESC LIMIT 1)
      ) THEN RAISE EXCEPTION 'Consent projection requires immutable patient-link decision evidence'; END IF;
      RETURN NEW;
    END $$;
    CREATE CONSTRAINT TRIGGER spotlight_consent_projection_evidence
      AFTER INSERT OR UPDATE ON spotlight_presentations DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION spotlight_consent_projection_guard();
    """)
    for table in ("spotlight_disclosures", "spotlight_consent_batches", "spotlight_consent_groups",
                  "spotlight_consent_items", "spotlight_consent_decisions", "spotlight_consent_events"):
        op.execute(f"""CREATE TRIGGER {table}_immutable BEFORE UPDATE OR DELETE ON {table}
          FOR EACH ROW EXECUTE FUNCTION doctor_spotlight_immutable();
          CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table}
          FOR EACH STATEMENT EXECUTE FUNCTION doctor_spotlight_immutable();""")
    ids = ",".join(f"'{identity}'" for identity, _ in EVENTS)
    assignment = " OR ".join(
        f"(id='{identity}' AND event_key IS NOT NULL AND event_key='{event}')"
        for identity, event in EVENTS) + f" OR (id NOT IN ({ids}) AND event_key IS NULL)"
    op.drop_constraint("ck_email_template_assignment", "email_templates", type_="check")
    op.create_check_constraint("ck_email_template_assignment", "email_templates", assignment)
    op.drop_constraint("ck_email_template_provenance", "email_templates", type_="check")
    op.create_check_constraint("ck_email_template_provenance", "email_templates",
        f"(provenance='migration_seed' AND id IN ({ids}) AND created_by IS NULL) "
        "OR (provenance='administrator' AND created_by IS NOT NULL)")
    op.drop_constraint("ck_email_attempt_purpose", "email_attempts", type_="check")
    op.create_check_constraint("ck_email_attempt_purpose", "email_attempts",
        "purpose IN ('password_recovery','account_invitation','template_test','allergy_schedule','testimonial_marketing_consent')")
    op.execute("""
      INSERT INTO email_templates(id,name,description,subject,html,text,event_key,version,provenance)
      VALUES('e7e80000-0000-4000-8000-000000000008','Testimonial marketing consent',
        'Voluntary Patient permission for the creating Doctor. No clinical details or attachments.',
        'Your choice: testimonial marketing permission',
        '<p>You have been invited to review a testimonial.</p><p>Permission is voluntary and is for the Doctor''s marketing and promotional use. Your choice does not affect your care.</p><p>You may approve or decline each item. No decision is made by opening this email or link.</p><p><a href="{{review_url}}">Review and choose</a></p><p>Review link: {{review_url}}</p><p>This private link expires in {{expiry_hours}} hours. Do not forward it; anyone with it can respond.</p>',
        'You have been invited to review a testimonial.
Permission is voluntary and is for the Doctor''s marketing and promotional use. Your choice does not affect your care.
You may approve or decline each item. Opening this email or link does not record a decision.
Review and choose: {{review_url}}
This private link expires in {{expiry_hours}} hours. Do not forward it; anyone with it can respond.',
        'testimonial_marketing_consent',1,'migration_seed')
    """)


def downgrade():
    raise RuntimeError("Consent and private disclosures require a reviewed evidence-preservation plan.")
