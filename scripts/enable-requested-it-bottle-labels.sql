-- PREPARED ONLY: requires independent operator approval of this exact target
-- and verified recovery evidence before a host operator may execute it.
-- Not called by startup, requests or any automatic migration runner.
-- No Alembic stamp, business writes, queue inserts or worker activation.
-- Keep ordinary services stopped while applying and use the documented
-- bounded lifespan-off service for the explicit single-order operation.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(5310057);
LOCK TABLE imm_label_states, imm_document_objects IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF (SELECT array_agg(version_num ORDER BY version_num) FROM alembic_version)
       IS DISTINCT FROM ARRAY['0124_it_order_documents']::varchar[] THEN
    RAISE EXCEPTION 'Only the separately approved box-only predecessor is supported';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name IN ('imm_label_states','imm_document_objects')
      AND column_name='kind') THEN
    RAISE EXCEPTION 'Extension already or partially installed; reconcile catalog before any retry';
  END IF;
  IF EXISTS (SELECT 1 FROM imm_label_states WHERE state='leased')
     OR EXISTS (SELECT 1 FROM imm_document_objects WHERE state='writing') THEN
    RAISE EXCEPTION 'Resolve existing document leases and unknown writes before schema activation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM immunotherapy_orders
    WHERE id='60aef5ec-04b1-46c7-a724-5f926e47eeaf' AND number='IT-000003') THEN
    RAISE EXCEPTION 'Exact requested saved identity is absent';
  END IF;
END $$;
ALTER TABLE imm_label_states ADD COLUMN kind varchar(24) NOT NULL DEFAULT 'box-labels';
ALTER TABLE imm_document_objects ADD COLUMN kind varchar(24) NOT NULL DEFAULT 'box-labels';
ALTER TABLE imm_label_states DROP CONSTRAINT imm_label_states_pkey;
ALTER TABLE imm_label_states ADD CONSTRAINT imm_label_states_pkey PRIMARY KEY (order_id,kind);
DROP INDEX uq_imm_document_active;
CREATE UNIQUE INDEX uq_imm_document_active ON imm_document_objects(order_id,kind) WHERE state='active';
ALTER TABLE imm_label_states ADD CONSTRAINT imm_label_states_kind CHECK (kind IN ('box-labels','bottle-labels'));
ALTER TABLE imm_document_objects ADD CONSTRAINT imm_document_objects_kind CHECK (kind IN ('box-labels','bottle-labels'));
COMMIT;
