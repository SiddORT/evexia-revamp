"""Install scoped readable Immunotherapy document-folder guards."""
from alembic import op

revision = "0159_readable_it_document_folders"
down_revision = "0158_doctor_my_day"
branch_labels = depends_on = None


def upgrade():
    op.execute(r"""
    LOCK TABLE immunotherapy_orders, files IN SHARE ROW EXCLUSIVE MODE;

    CREATE OR REPLACE FUNCTION imm_readable_prescription_key(owner uuid, file_id uuid, logical_key text)
    RETURNS boolean LANGUAGE sql STABLE STRICT AS $$
      SELECT EXISTS (
        SELECT 1 FROM immunotherapy_orders
        WHERE id = owner AND number ~ '^IT-[0-9]{1,45}$'
          AND split_part(logical_key, '/', 3) = number
          AND logical_key ~ ('^orders/immunotherapy/IT-[0-9]{1,45}/prescriptions/'
                             || file_id::text || '\.(jpg|jpeg|png|pdf|webp)$')
      )
    $$;

    -- Retain the predecessor's frozen predicate verbatim, rather than rewriting
    -- unrelated owner contracts or accepting arbitrary readable folder names.
    DO $$ DECLARE previous text; BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='files'::regclass
                      AND conname='file_readable_imm_key' AND convalidated) THEN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='files'::regclass
                   AND conname='file_readable_imm_key') THEN
          ALTER TABLE files VALIDATE CONSTRAINT file_readable_imm_key;
        ELSE
          IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='files'::regclass
                         AND tgname='imm_prescription_binding' AND tgenabled='O') THEN
            RAISE EXCEPTION 'Existing order prescription ownership guards are required';
          END IF;
          SELECT pg_get_expr(conbin, conrelid) INTO STRICT previous FROM pg_constraint
            WHERE conrelid='files'::regclass AND conname='file_logical_key' AND convalidated;
          ALTER TABLE files RENAME CONSTRAINT file_logical_key TO file_legacy_logical_key;
          EXECUTE 'ALTER TABLE files ADD CONSTRAINT file_logical_key CHECK (('
            || previous || ') OR (imm_staging_id IS NOT NULL AND imm_order_id IS NOT NULL'
            || ' AND patient_id IS NOT NULL AND category=''documents'' AND '
            || 'imm_readable_prescription_key(imm_order_id,id,object_key)))';
          ALTER TABLE files DROP CONSTRAINT file_legacy_logical_key;
          ALTER TABLE files ADD CONSTRAINT file_readable_imm_key CHECK (
            object_key NOT LIKE 'orders/immunotherapy/IT-%'
            OR (imm_order_id IS NOT NULL AND imm_readable_prescription_key(imm_order_id,id,object_key))
          );
        END IF;
      END IF;
    END $$;

    CREATE OR REPLACE FUNCTION imm_document_number_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF OLD.number IS DISTINCT FROM NEW.number AND EXISTS (
        SELECT 1 FROM imm_document_scopes WHERE id=OLD.id
      ) THEN
        RAISE EXCEPTION 'Saved document folder numbers are immutable';
      END IF;
      RETURN NEW;
    END $$;
    DROP TRIGGER IF EXISTS imm_document_number_immutable ON immunotherapy_orders;
    CREATE TRIGGER imm_document_number_immutable BEFORE UPDATE OF number ON immunotherapy_orders
    FOR EACH ROW EXECUTE FUNCTION imm_document_number_immutable();
    """)


def downgrade():
    # Fail closed if readable IT- prescription keys already exist.
    op.execute(r"""
    LOCK TABLE immunotherapy_orders, files IN SHARE ROW EXCLUSIVE MODE;

    DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM files WHERE object_key LIKE 'orders/immunotherapy/IT-%'
      ) THEN
        RAISE EXCEPTION 'Cannot downgrade readable IT document folders while readable IT- prescription keys exist';
      END IF;
    END $$;

    DROP TRIGGER IF EXISTS imm_document_number_immutable ON immunotherapy_orders;
    DROP FUNCTION IF EXISTS imm_document_number_immutable();
    ALTER TABLE files DROP CONSTRAINT IF EXISTS file_readable_imm_key;
    ALTER TABLE files DROP CONSTRAINT file_logical_key;
    ALTER TABLE files ADD CONSTRAINT file_logical_key CHECK (
      (imm_staging_id IS NULL AND (
        object_key ~ '^(patients|mrs|kits|lupin)/[0-9a-f-]{36}/(profile|documents)/[0-9a-f-]{36}\.(jpg|jpeg|png|pdf|webp)$'
        AND split_part(object_key, '/', 1) = CASE WHEN patient_id IS NOT NULL THEN 'patients' WHEN mr_id IS NOT NULL THEN 'mrs' WHEN kits_owner_id IS NOT NULL THEN 'kits' ELSE 'lupin' END
        AND split_part(object_key, '/', 2) = COALESCE(patient_id, mr_id, kits_owner_id, lupin_owner_id)::text
        AND split_part(object_key, '/', 3) = category
        AND split_part(split_part(object_key, '/', 4), '.', 1) = id::text
      ))
      OR (imm_staging_id IS NOT NULL AND patient_id IS NOT NULL AND category = 'documents' AND (
        object_key ~ ('^staging/immunotherapy/' || imm_staging_id::text || '/prescriptions/' || id::text || '\.(jpg|jpeg|png|pdf|webp)$')
        OR (imm_order_id IS NOT NULL AND object_key ~ ('^orders/immunotherapy/' || imm_order_id::text || '/prescriptions/' || id::text || '\.(jpg|jpeg|png|pdf|webp)$'))
      ))
    );
    DROP FUNCTION IF EXISTS imm_readable_prescription_key(uuid, uuid, text);
    """)
