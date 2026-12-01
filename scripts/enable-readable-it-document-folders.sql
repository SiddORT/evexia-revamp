-- Explicit host-operator installation ONLY. Not a startup hook or Alembic head.
-- Compatible with the existing box-only schema; activates no other feature.
-- Run separately only when operationally authorized. All DDL is transactional.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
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
                  AND conname='file_readable_imm_key') THEN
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
COMMIT;
