-- Exact original-preview capability repair; not an automatic startup migration.
-- Review the target, recovery coverage and this script before execution.
-- Stop writers first. Does not advance Alembic, enqueue work, activate a worker,
-- copy prescriptions or modify saved orders or existing box/bottle revisions.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(5310057);
LOCK TABLE imm_label_states, imm_document_objects IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF current_database() <> 'heliumdb'
     OR (SELECT system_identifier::text FROM pg_control_system()) <> '7689828272860483604'
     OR (SELECT oid FROM pg_database WHERE datname = current_database()) <> 16384 THEN
    RAISE EXCEPTION 'Original reviewed database target is required';
  END IF;
  IF (SELECT array_agg(version_num ORDER BY version_num) FROM alembic_version)
       IS DISTINCT FROM ARRAY['0124_it_order_documents']::varchar[] THEN
    RAISE EXCEPTION 'Only the reviewed predecessor extension is supported';
  END IF;
  IF (SELECT count(*) FROM pg_constraint
      WHERE conrelid IN ('imm_label_states'::regclass,'imm_document_objects'::regclass)
        AND conname IN ('imm_label_states_kind','imm_document_objects_kind')
        AND convalidated AND contype = 'c'
        AND pg_get_constraintdef(oid) =
          'CHECK (((kind)::text = ANY ((ARRAY[''box-labels''::character varying, ''bottle-labels''::character varying])::text[])))')
       <> 2 THEN
    RAISE EXCEPTION 'Expected validated box/bottle constraints required; do not retry a partial or already applied extension';
  END IF;
  IF EXISTS (SELECT 1 FROM imm_label_states WHERE state = 'leased')
     OR EXISTS (SELECT 1 FROM imm_document_objects WHERE state = 'writing') THEN
    RAISE EXCEPTION 'Resolve document leases and unknown writes before activation';
  END IF;
  PERFORM 1 FROM immunotherapy_orders
    WHERE id = '60aef5ec-04b1-46c7-a724-5f926e47eeaf'
      AND number = 'IT-000003' AND status = 'In process'
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The exact requested approved order must still be present';
  END IF;
END $$;
ALTER TABLE imm_label_states DROP CONSTRAINT imm_label_states_kind;
ALTER TABLE imm_label_states ADD CONSTRAINT imm_label_states_kind
  CHECK (kind IN ('box-labels','bottle-labels','shipping-address'));
ALTER TABLE imm_document_objects DROP CONSTRAINT imm_document_objects_kind;
ALTER TABLE imm_document_objects ADD CONSTRAINT imm_document_objects_kind
  CHECK (kind IN ('box-labels','bottle-labels','shipping-address'));
COMMIT;
