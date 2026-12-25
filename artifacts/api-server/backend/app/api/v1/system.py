from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.core.development_identity import LOADED_IDENTITY
from app.core.config import Settings, get_settings
from app.services.verification import ClamdScanner

router = APIRouter(tags=["system"])


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/health/scanner")
def scanner_readiness(settings: Settings = Depends(get_settings)):
    """Scanner-specific probe; scanner outages do not affect general API readiness."""
    if settings.scanner_backend != "clamd":
        raise HTTPException(
            status_code=503,
            detail={"status": "unavailable", "backend": settings.scanner_backend},
        )
    if not ClamdScanner().ping(settings):
        raise HTTPException(
            status_code=503,
            detail={"status": "unreachable", "backend": "clamd"},
        )
    return {"status": "ready", "backend": "clamd"}


@router.get("/version")
def version():
    # Captured when this process loaded, never relabelled from mutable Git/files.
    return {"api": "v1", "release": LOADED_IDENTITY,
            "capabilities": {"openingStockEdit": True}}


@router.get("/health/readiness")
def readiness(db: Session = Depends(get_db)):
    try:
        # Deployment health must verify the identity schema, not just a live socket.
        # Reject predecessor releases even where obsolete nullable fields would
        # let a subset of requests appear to work during an unsafe mixed rollout.
        from app.core.schema import SCHEMA_REVISION
        revisions = db.execute(text("SELECT version_num FROM alembic_version")).scalars().all()
        # The rate normalization is separately operator-activated, never an
        # automatic upgrade target. It alters no identity/directory contracts.
        # Do not carry this predecessor exception into an unrelated future pin.
        accepted = [[SCHEMA_REVISION]]
        if SCHEMA_REVISION == "0154_pricing_same_date_revisions":
            accepted.append(["0155_allergy_appointment_rejection"])
        if SCHEMA_REVISION == "0153_adjustment_consumption_edits":
            accepted.append(["0154_pricing_same_date_revisions"])
        if SCHEMA_REVISION == "0152_movement_edit":
            accepted.append(["0153_adjustment_consumption_edits"])
        if SCHEMA_REVISION == "0151_manual_consumption":
            accepted.append(["0152_movement_edit"])
        if SCHEMA_REVISION == "0150_allergen_remark":
            accepted.append(["0151_manual_consumption"])
        if SCHEMA_REVISION == "0149_vendor_split_address":
            accepted.append(["0150_allergen_remark"])
        if SCHEMA_REVISION == "0148_doctor_partial_location":
            accepted.append(["0149_vendor_split_address"])
        if SCHEMA_REVISION == "0147_hsn_transfer_permissions":
            accepted.append(["0148_doctor_partial_location"])
        if SCHEMA_REVISION == "0146_symptom_transfer_permissions":
            accepted.append(["0147_hsn_transfer_permissions"])
        if SCHEMA_REVISION == "0145_doctor_invoice_detailed":
            accepted.append(["0146_symptom_transfer_permissions"])
        if SCHEMA_REVISION == "0144_doctor_follow_ups":
            accepted.append(["0145_doctor_invoice_detailed"])
        if SCHEMA_REVISION == "0141_episodes_source_merge":
            accepted.extend([
                ["0143_spotlight_deletions_source_merge"],
                ["0144_doctor_follow_ups"],
            ])
        if SCHEMA_REVISION == "0136_allergy_consent_merge":
            # Compatibility with these reviewed installed successors is not
            # authorization to migrate or advance the coordinated source target.
            accepted.extend([
                ["0140_doctor_episodes"],
                ["0137_spotlight_revisions_downloads"],
                ["0138_reporting_spotlight_merge"],
                ["0142_spotlight_deletions"],
            ])
        if SCHEMA_REVISION == "0135_allergy_results":
            accepted.append(["0136_mr_reporting_admin"])
        if SCHEMA_REVISION == "0130_it_shipping_address":
            accepted.append(["0131_it_abroad_letter"])
        if SCHEMA_REVISION == "0124_it_order_documents":
            accepted.append(["0125_document_staged_merge"])
            accepted.append(["0126_it_bottle_labels"])
        if SCHEMA_REVISION == "0122_it_finished_inventory":
            accepted.append(["0123_finished_staged_merge"])
        if SCHEMA_REVISION == "0120_doctor_email_release":
            accepted.append(["0121_doctor_release_merge"])
        if SCHEMA_REVISION == "0118_doctor_invitations":
            accepted.append(["0119_doctor_staged_merge"])
        if SCHEMA_REVISION == "0118_patient_doctor_mapping":
            accepted.append(["0119_patient_mapping_merge"])
        if SCHEMA_REVISION == "0116_achievement_history":
            accepted.append(["0117_history_staged_merge"])
        if SCHEMA_REVISION == "0114_free_kit_limits":
            accepted.append(["0115_free_kit_staged_merge"])
        if SCHEMA_REVISION == "0041_location_geography":
            accepted.append(["0042_rate_hundredths"])
        if SCHEMA_REVISION == "0043_email_templates":
            # PR is an explicit additive successor, not an automatic migration
            # target or authorization to activate it on a managed database.
            accepted.append(["0044_purchase_received"])
        if SCHEMA_REVISION == "0044_purchase_received":
            # Explicit additive batch successor, never automatic activation.
            accepted.append(["0045_pr_batch_numbers"])
        if SCHEMA_REVISION == "0102_category_count_tariffs":
            # Runtime compatibility only: never change the development target
            # or activate the staged scheduler by accepting this exact merge.
            accepted.append(["0103_tariff_staged_merge"])
        if SCHEMA_REVISION == "0104_combination_pricing":
            accepted.append(["0105_combination_staged_merge"])
        if SCHEMA_REVISION == "0106_combination_rule_status":
            accepted.append(["0107_combination_status_merge"])
        if SCHEMA_REVISION == "0106_territory_assignments":
            accepted.append(["0107_territory_staged_merge"])
        if SCHEMA_REVISION == "0108_doctor_mr_mapping":
            accepted.append(["0109_mapping_staged_merge"])
        if SCHEMA_REVISION == "0110_retire_legacy_pricing":
            accepted.append(["0111_pricing_retirement_merge"])
        if SCHEMA_REVISION == "0112_settlement_credits":
            accepted.append(["0113_credits_staged_merge"])
        if revisions not in accepted:
            raise RuntimeError("Coordinated schema release required")
        from app.services.directory_runtime import ready
        ready(db)
        from app.services.account_crypto import ready as accounts_ready
        accounts_ready(db)
        from app.core.config import get_settings
        from app.services.communication_crypto import CommunicationCrypto
        CommunicationCrypto(get_settings())
        # Reviewed Staff successors retain every predecessor capability.
        # Catalogue-only successor inherits every predecessor readiness probe.
        # Shipment status CHECK expansion retains all numbering and predecessor
        # probes; accepting this exact successor must not skip capability checks.
        # accounts_ready above also verifies the exact new successor fields.
        if revisions == ["0166_role_permissions"]:
            from app.services.report_access import ready as role_permissions_ready
            role_permissions_ready(db)
            revisions = ["0165_custom_symptom_review"]
        if revisions == ["0165_custom_symptom_review"]:
            from app.services.symptoms import ready_review
            ready_review(db)
            revisions = ["0164_talk_to_data"]
        if revisions == ["0164_talk_to_data"]:
            from app.services.talk_to_data import ready as talk_ready
            talk_ready(db)
            revisions = ["0163_template_toggles"]
        if revisions == ["0163_template_toggles"]:
            db.execute(text("SELECT enabled FROM email_templates LIMIT 0"))
            db.execute(text("SELECT enabled,version FROM inventory_expiry_templates LIMIT 0"))
            revisions = ["0162_notification_events"]
        if revisions == ["0162_notification_events"]:
            from app.services.notification_events import ready as notifications_ready
            notifications_ready(db)
            revisions = ["0161_stellergo_visibility"]
        if revisions == ["0161_stellergo_visibility"]:
            from app.services.stellergo import ready_visibility
            ready_visibility(db)
            revisions = ["0160_doctor_custom_symptoms"]
        if revisions == ["0160_doctor_custom_symptoms"]:
            from app.services.episodes import ready_custom_symptoms
            ready_custom_symptoms(db)
            revisions = ["0159_readable_it_document_folders"]
        if revisions == ["0159_readable_it_document_folders"]:
            if not db.scalar(text("""
                SELECT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conrelid='files'::regclass
                      AND conname='file_readable_imm_key'
                      AND convalidated
                ) AND EXISTS (
                    SELECT 1 FROM pg_trigger
                    WHERE tgrelid='immunotherapy_orders'::regclass
                      AND tgname='imm_document_number_immutable'
                      AND tgenabled='O'
                )
            """)):
                raise RuntimeError("Readable IT document folder guards required")
            revisions = ["0158_doctor_my_day"]
        if revisions == ["0158_doctor_my_day"]:
            from app.services.my_day import ready as my_day_ready
            my_day_ready(db)
            revisions = ["0157_best_practice_publication"]
        if revisions == ["0157_best_practice_publication"]:
            db.execute(text("SELECT published FROM best_practice_revisions LIMIT 0"))
            revisions = ["0156_best_practices_library"]
        if revisions in (["0153_adjustment_consumption_edits"], ["0154_pricing_same_date_revisions"], ["0155_allergy_appointment_rejection"], ["0156_best_practices_library"]):
            db.execute(text("SELECT id,adjustment_id,version,actor_id,event_id,created_at,payload_ciphertext FROM inventory_adjustment_revisions LIMIT 0"))
            db.execute(text("SELECT id,consumption_id,version,actor_id,event_id,created_at,payload_ciphertext FROM inventory_manual_consumption_revisions LIMIT 0"))
            db.execute(text("SELECT adjustment_revision FROM inventory_lots LIMIT 0"))
            if not db.scalar(text("""
                SELECT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conrelid='inventory_lots'::regclass
                      AND conname='uq_inventory_adjustment_revision'
                      AND contype='u'
                      AND ARRAY(
                          SELECT a.attname::text FROM unnest(conkey) WITH ORDINALITY k(attnum,position)
                          JOIN pg_attribute a ON a.attrelid=conrelid AND a.attnum=k.attnum
                          ORDER BY k.position
                      ) = ARRAY['adjustment_id','adjustment_revision']
                )
            """)):
                raise RuntimeError("Adjustment revision lot uniqueness required")
            for table, imm_name, trunc_name in (
                ("inventory_adjustment_revisions", "inventory_adjustment_revisions_immutable", "inventory_adjustment_revisions_no_truncate"),
                ("inventory_manual_consumption_revisions", "inventory_manual_consumption_revisions_immutable", "inventory_manual_consumption_revisions_no_truncate"),
            ):
                for name, trigger_type in ((imm_name, 27), (trunc_name, 34)):
                    if not db.scalar(text("""
                        SELECT EXISTS (
                            SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
                            WHERE t.tgrelid=CAST(:table AS regclass)
                              AND t.tgname=:name AND t.tgenabled='O'
                              AND t.tgtype=:trigger_type
                              AND p.proname='inventory_immutable'
                        )
                    """), {"table": table, "name": name, "trigger_type": trigger_type}):
                        raise RuntimeError("Adjustment/consumption revision history guards required")
            revisions = ["0152_movement_edit"]
        if revisions == ["0152_movement_edit"]:
            db.execute(text("SELECT revision,is_reversal FROM in_house_postings LIMIT 0"))
            revisions = ["0151_manual_consumption"]
        if revisions == ["0151_manual_consumption"]:
            db.execute(text("SELECT id,product_id,lot_id,location_id,order_id,quantity,actor_id,event_id,created_at,payload_ciphertext FROM inventory_manual_consumptions LIMIT 0"))
            revisions = ["0150_allergen_remark"]
        if revisions == ["0150_allergen_remark"]:
            db.execute(text("SELECT remark FROM allergen_products LIMIT 0"))
            revisions = ["0149_vendor_split_address"]
        if revisions == ["0149_vendor_split_address"]:
            from app.services.vendors import require_split_address
            require_split_address(db)
            revisions = ["0148_doctor_partial_location"]
        if revisions == ["0148_doctor_partial_location"]:
            revisions = ["0147_hsn_transfer_permissions"]
        if revisions == ["0147_hsn_transfer_permissions"]:
            revisions = ["0146_symptom_transfer_permissions"]
        if revisions == ["0146_symptom_transfer_permissions"]:
            revisions = ["0145_doctor_invoice_detailed"]
        if revisions == ["0145_doctor_invoice_detailed"]:
            revisions = ["0144_doctor_follow_ups"]
        if revisions == ["0144_doctor_follow_ups"]:
            from app.services.follow_ups import ready as followups_ready
            followups_ready(db)
            revisions = ["0143_spotlight_deletions_source_merge"]
        if revisions == ["0143_spotlight_deletions_source_merge"]:
            from app.services.spotlight_capability import require_deletions
            require_deletions(db)
            revisions = ["0141_episodes_source_merge"]
        if revisions == ["0141_episodes_source_merge"]:
            from app.services.episodes import ready as episodes_ready
            episodes_ready(db)
            revisions = ["0139_website_source_merge"]
        if revisions == ["0139_website_source_merge"]:
            from app.services.doctor_contact_storage import require_website
            require_website(db)
            revisions = ["0138_reporting_spotlight_merge"]
        if revisions == ["0137_doctor_website"]:
            from app.services.doctor_contact_storage import require_website
            require_website(db)
            revisions = ["0136_allergy_consent_merge"]
        if revisions == ["0140_doctor_episodes"]:
            from app.services.episodes import ready as episodes_ready
            episodes_ready(db)
            revisions = ["0136_allergy_consent_merge"]
        if revisions == ["0138_reporting_spotlight_merge"]:
            from app.services.mr_admin_references import ready as reporting_ready
            reporting_ready(db)
            revisions = ["0137_spotlight_revisions_downloads"]
        if revisions == ["0142_spotlight_deletions"]:
            from app.services.spotlight_capability import require_deletions
            require_deletions(db)
            revisions = ["0137_spotlight_revisions_downloads"]
        if revisions == ["0137_spotlight_revisions_downloads"]:
            from app.services.spotlight_capability import require_revisions
            require_revisions(db)
            revisions = ["0136_allergy_consent_merge"]
        if revisions == ["0136_allergy_consent_merge"]:
            from app.services.spotlight_capability import require as consent_required
            from app.services.email_templates import resolve_event
            consent_required(db)
            resolve_event(db, "testimonial_marketing_consent")
            revisions = ["0135_allergy_results"]
        if revisions == ["0136_mr_reporting_admin"]:
            from app.services.mr_admin_references import ready as reporting_ready
            reporting_ready(db)
            revisions = ["0135_allergy_results"]
        if revisions == ["0135_allergy_results"]:
            from app.services.allergy_results import ready as results_ready
            results_ready(db)
            revisions = ["0134_spotlight_category_merge"]
        if revisions in (["0133_doctor_spotlight"], ["0133_product_category_tags"],
                         ["0134_spotlight_category_merge"]):
            revisions = ["0132_stellergo_library"]
        stellergo_library = revisions == ["0132_stellergo_library"]
        if stellergo_library:
            from app.services.stellergo import ready as library_ready
            library_ready(db)
            revisions = ["0131_it_abroad_letter"]
        if revisions == ["0131_it_abroad_letter"]:
            from app.services.immunotherapy_box_labels import abroad_letter_ready
            abroad_letter_ready(db)
            revisions = ["0130_it_shipping_address"]
        if revisions == ["0130_it_shipping_address"]:
            from app.services.immunotherapy_box_labels import shipping_address_ready
            shipping_address_ready(db)
            revisions = ["0129_stellergo_templates"]
        if revisions == ["0129_stellergo_templates"]:
            if not stellergo_library:
                from app.services.stellergo import legacy_ready
                legacy_ready(db)
            revisions = ["0128_allergy_scheduling"]
        if revisions == ["0128_allergy_scheduling"]:
            from app.services.allergy_schedules import ready as scheduling_ready
            from app.services.order_cancellation import ready as cancellation_ready
            scheduling_ready(db)
            cancellation_ready(db)
            # Only reached when the independent coordinated schema target has
            # been explicitly advanced. Preserve the full predecessor walk.
            revisions = ["0126_it_bottle_labels"]
        if revisions == ["0126_it_bottle_labels"]:
            from app.services.immunotherapy_box_labels import bottle_labels_ready as labels_ready
            labels_ready(db)
            revisions = ["0125_document_staged_merge"]
        if revisions in (["0124_it_order_documents"], ["0125_document_staged_merge"]):
            from app.services.immunotherapy_box_labels import ready as box_ready
            box_ready(db)
            revisions = ["0123_finished_staged_merge"] if revisions == ["0125_document_staged_merge"] else ["0122_it_finished_inventory"]
        if revisions in (["0122_it_finished_inventory"], ["0123_finished_staged_merge"]):
            from app.services.finished_inventory import ready as finished_ready
            finished_ready(db)
            revisions = ["0121_doctor_release_merge"] if revisions == ["0123_finished_staged_merge"] else ["0120_doctor_email_release"]
        if revisions in (["0120_doctor_email_release"], ["0121_doctor_release_merge"]):
            from app.services.doctor_email_release import ready as release_ready
            release_ready(db)
            revisions = ["0119_patient_mapping_merge"] if revisions == ["0121_doctor_release_merge"] else ["0118_patient_doctor_mapping"]
        if revisions in (["0118_patient_doctor_mapping"], ["0119_patient_mapping_merge"]):
            from app.services.patient_mapping import ready as patient_mapping_ready
            patient_mapping_ready(db)
            revisions = ["0119_doctor_staged_merge"] if revisions == ["0119_patient_mapping_merge"] else ["0118_doctor_invitations"]
        if revisions in (["0118_doctor_invitations"], ["0119_doctor_staged_merge"]):
            from app.services.doctor_accounts import ready as doctor_accounts_ready
            doctor_accounts_ready(db)
            from app.services.email_templates import resolve_event
            resolve_event(db, "doctor_invitation")
            revisions = ["0117_history_staged_merge"] if revisions == ["0119_doctor_staged_merge"] else ["0116_achievement_history"]
        if revisions in (["0116_achievement_history"], ["0117_history_staged_merge"]):
            from app.services.achievement_history import ready as history_ready
            history_ready(db)
            revisions = ["0115_free_kit_staged_merge"] if revisions == ["0117_history_staged_merge"] else ["0114_free_kit_limits"]
        if revisions in (["0114_free_kit_limits"], ["0115_free_kit_staged_merge"]):
            from app.services.free_kits import ready as free_kits_ready
            free_kits_ready(db)
            revisions = ["0113_credits_staged_merge"] if revisions == ["0115_free_kit_staged_merge"] else ["0112_settlement_credits"]
        if revisions in (["0112_settlement_credits"], ["0113_credits_staged_merge"]):
            from app.services.credit_notes import ready as credits_ready
            credits_ready(db)
            revisions = ["0111_pricing_retirement_merge"] if revisions == ["0113_credits_staged_merge"] else ["0110_retire_legacy_pricing"]
        retired_pricing = revisions in (["0110_retire_legacy_pricing"], ["0111_pricing_retirement_merge"])
        if retired_pricing:
            from app.services.combination_order_pricing import ready as pricing_ready
            pricing_ready(db)
            revisions = ["0109_mapping_staged_merge"] if revisions == ["0111_pricing_retirement_merge"] else ["0108_doctor_mr_mapping"]
        if revisions in (["0108_doctor_mr_mapping"], ["0109_mapping_staged_merge"]):
            from app.services.doctor_mapping import ready as mapping_ready
            mapping_ready(db)
            revisions = ["0107_territory_staged_merge"] if revisions == ["0109_mapping_staged_merge"] else ["0106_territory_assignments"]
        if revisions in (["0106_territory_assignments"], ["0107_territory_staged_merge"]):
            db.execute(text('SELECT "coverageScope","hqIds","areaIds" FROM mr_directory LIMIT 0'))
            db.execute(text('SELECT "zoneId","hqId","areaId" FROM doctor_directory LIMIT 0'))
            revisions = ["0107_combination_status_merge"] if revisions == ["0107_territory_staged_merge"] else ["0106_combination_rule_status"]
        staged_tariff_merge = revisions in (["0103_tariff_staged_merge"], ["0105_combination_staged_merge"], ["0107_combination_status_merge"])
        if revisions in (["0106_combination_rule_status"], ["0107_combination_status_merge"]):
            from app.services.combination_rules import ready as combination_rules_ready
            combination_rules_ready(db)
            revisions = ["0105_combination_staged_merge"] if staged_tariff_merge else ["0104_combination_pricing"]
        if revisions in (["0104_combination_pricing"], ["0105_combination_staged_merge"]):
            from app.services.combination_pricing import ready as combination_ready
            combination_ready(db)
            revisions = ["0103_tariff_staged_merge"] if staged_tariff_merge else ["0102_category_count_tariffs"]
        if revisions in (["0102_category_count_tariffs"], ["0103_tariff_staged_merge"]):
            if not retired_pricing:
                raise RuntimeError("Retired pricing runtime requires the coordinated retirement migration")
            revisions = ["0100_applicable_gst"]
        if revisions == ["0100_applicable_gst"]:
            from app.services.gst_settings import ready as gst_ready
            gst_ready(db)
            revisions = ["0098_opening_corrections"]
        if revisions == ["0098_opening_corrections"]:
            # Opening-only ancestry deliberately excludes the staged low-stock
            # and designation branches. Retain every 0096 predecessor probe.
            db.execute(text("SELECT id,opening_id,version,actor_id,event_id,created_at,payload_ciphertext FROM opening_stock_revisions LIMIT 0"))
            db.execute(text("SELECT opening_revision FROM inventory_lots LIMIT 0"))
            if not db.scalar(text("""
                SELECT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conrelid='inventory_lots'::regclass
                      AND conname='uq_inventory_opening_revision'
                      AND contype='u'
                      AND ARRAY(
                          SELECT a.attname::text FROM unnest(conkey) WITH ORDINALITY k(attnum,position)
                          JOIN pg_attribute a ON a.attrelid=conrelid AND a.attnum=k.attnum
                          ORDER BY k.position
                      ) = ARRAY['opening_id','opening_revision']
                )
            """)):
                raise RuntimeError("Opening revision lot uniqueness required")
            for name, trigger_type in (("opening_stock_revisions_immutable", 27),
                                       ("opening_stock_revisions_no_truncate", 34)):
                if not db.scalar(text("""
                    SELECT EXISTS (
                        SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
                        WHERE t.tgrelid='opening_stock_revisions'::regclass
                          AND t.tgname=:name AND t.tgenabled='O'
                          AND t.tgtype=:trigger_type
                          AND p.proname='inventory_immutable'
                    )
                """), {"name": name, "trigger_type": trigger_type}):
                    raise RuntimeError("Opening correction history guards required")
            # The merged VPS schema must validate BOTH branches: tariff/GST/
            # opening above, then HSN/quantity AND staged designation/low-stock.
            revisions = (["0097_hsn_staged_merge"] if staged_tariff_merge
                         else ["0096_hsn_master"])
        if revisions in (["0096_hsn_master"], ["0097_hsn_staged_merge"]):
            db.execute(text("SELECT id,code,gst,status,version,created_by,updated_by,created_at,updated_at FROM hsn_mappings LIMIT 0"))
            db.execute(text("SELECT mapping_id,version,actor_id,at,before_code,before_gst,before_status,after_code,after_gst,after_status FROM hsn_changes LIMIT 0"))
            db.execute(text("SELECT hsn_code FROM allergen_products LIMIT 0"))
            revisions = (["0095_quantity_staged_merge"] if revisions == ["0097_hsn_staged_merge"]
                         else ["0092_quantity_hundredths"])
        if revisions in (["0092_quantity_hundredths"], ["0095_quantity_staged_merge"]):
            quantity_successor = revisions[0]
            from app.services.quantity_precision import ready as quantity_ready
            quantity_ready(db)
            db.execute(text("SELECT kind,owner_id,location_key,original,normalized,residual FROM quantity_precision_locations LIMIT 0"))
            db.execute(text("SELECT purpose,record_id,original_digest,normalized_ciphertext FROM quantity_precision_snapshots LIMIT 0"))
            db.execute(text("SELECT allergen_id,original,normalized,residual FROM quantity_precision_thresholds LIMIT 0"))
            for table in ("inventory_postings", "in_house_postings"):
                db.execute(text(f"SELECT precision_epoch FROM {table} LIMIT 0"))
                if not db.scalar(text("""
                    SELECT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
                    WHERE t.tgrelid=CAST(:table AS regclass) AND t.tgname='quantity_hundredths'
                      AND t.tgenabled='O' AND p.proname='guard_quantity_hundredths')
                """), {"table": table}):
                    raise RuntimeError("Quantity precision insertion guards required")
            revisions = (["0093_designation_short_name"] if quantity_successor == "0095_quantity_staged_merge"
                         else ["0093_language_status"])
        if revisions == ["0093_designation_short_name"]:
            db.execute(text('SELECT "shortName" FROM designations LIMIT 0'))
            revisions = ["0094_language_low_stock_merge"]
        if revisions in (["0093_language_status"], ["0094_language_low_stock_merge"]):
            db.execute(text("SELECT status FROM languages LIMIT 0"))
            db.execute(text("SELECT before_status,after_status FROM language_changes LIMIT 0"))
            revisions = (["0092_low_stock_cron"] if revisions == ["0094_language_low_stock_merge"]
                         else ["0089_it_material_pricing"])
        if revisions == ["0092_low_stock_cron"]:
            from app.services.low_stock_settings import ready as low_stock_ready
            low_stock_ready(db)
            revisions = ["0091_low_stock_alerts"]
        if revisions == ["0091_low_stock_alerts"]:
            from app.services.low_stock_settings import ready as low_stock_ready
            low_stock_ready(db, recurring=False)
            from app.services.purchase_received_crypto import ReceiptCrypto
            ReceiptCrypto(get_settings())
            revisions = ["0089_it_material_pricing"]
        if revisions == ["0089_it_material_pricing"]:
            db.execute(text("SELECT id,product_id,request_id,request_digest,created_by FROM immunotherapy_dilution_material LIMIT 0"))
            revisions = ["0090_settlement_verification"]
        if revisions == ["0090_settlement_verification"]:
            # Retain verification and all invoice/predecessor readiness probes.
            if not db.scalar(text("""
                SELECT EXISTS (
                  SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
                  WHERE t.tgrelid='settlement_entries'::regclass
                    AND t.tgname='settlement_entries_immutable'
                    AND t.tgenabled='O'
                    AND p.proname='guard_settlement_entry_verification')
            """)):
                raise RuntimeError("Settlement verification guard required")
            revisions = ["0089_invoice_settings"]
        if revisions == ["0089_invoice_settings"]:
            from app.services.invoice_settings import ready as invoice_settings_ready
            invoice_settings_ready(db)
            from app.services.purchase_received_crypto import ReceiptCrypto
            ReceiptCrypto(get_settings())
            revisions = ["0088_gst_settings"]
        if revisions == ["0088_gst_settings"]:
            db.execute(text("SELECT id,version,cutoff_date,before_rate,on_after_rate FROM gst_settings LIMIT 0"))
            revisions = ["0087_pricing_rule_categories"]
        if revisions == ["0087_pricing_rule_categories"]:
            if not retired_pricing:
                raise RuntimeError("Legacy pricing schema is not supported by this runtime")
            revisions = ["0086_immunotherapy_extract"]
        if revisions == ["0086_immunotherapy_extract"]:
            db.execute(text("SELECT category_id,version,payload_ciphertext FROM immunotherapy_extract_settings LIMIT 0"))
            revisions = ["0086_it_pricing_rules"]
        if revisions == ["0086_it_pricing_rules"]:
            db.execute(text("SELECT key,actor_id,payload_ciphertext FROM it_combination_requests LIMIT 0"))
            from app.services.purchase_received_crypto import ReceiptCrypto
            ReceiptCrypto(get_settings())
            revisions = ["0085_placement_email_details"]
        if revisions == ["0085_placement_email_details"]:
            # Content-only successor inherits every predecessor readiness probe.
            from app.services.email_templates import resolve_event
            resolve_event(db, "mr_immunotherapy_placed")
            revisions = ["0084_allergen_expiry"]
        if revisions == ["0084_allergen_expiry"]:
            db.execute(text("SELECT id,source_kind,batch_id,actor_id,created_at,payload_ciphertext FROM inventory_batch_costs LIMIT 0"))
            db.execute(text("SELECT id,source_kind,batch_id,actor_id,event_id,created_at,payload_ciphertext FROM inventory_expiry_disposals LIMIT 0"))
            db.execute(text("SELECT key,actor_id,digest,payload_ciphertext FROM inventory_expiry_requests LIMIT 0"))
            db.execute(text("SELECT source_kind,cursor,updated_at FROM inventory_expiry_scans LIMIT 0"))
            db.execute(text("SELECT source_kind,batch_id,detected_at FROM inventory_expiry_separations LIMIT 0"))
            db.execute(text("SELECT day,status,category,updated_at,lease_until,token FROM inventory_expiry_digests LIMIT 0"))
            db.execute(text("SELECT key,subject,introduction FROM inventory_expiry_templates LIMIT 0"))
            db.execute(text("SELECT disposal_id FROM in_house_postings LIMIT 0"))
            revisions = ["0083_immunotherapy_batches"]
        if revisions == ["0083_immunotherapy_batches"]:
            db.execute(text("SELECT month,last_ordinal FROM immunotherapy_batch_counters LIMIT 0"))
            revisions = ["0082_order_drafts"]
        if revisions == ["0082_order_drafts"]:
            db.execute(text("SELECT id,kind,created_by,mr_scope,version,payload_ciphertext,last_request,submitted_order_id,submitted_version,created_at,updated_at FROM order_drafts LIMIT 0"))
            db.execute(text("SELECT draft_id,file_id FROM order_draft_attachments LIMIT 0"))
            db.execute(text("SELECT key,draft_id,actor_id,response_ciphertext FROM order_draft_requests LIMIT 0"))
            revisions = ["0081_immunotherapy_alerts"]
        if revisions == ["0081_immunotherapy_alerts"]:
            from app.services.email_templates import resolve_event
            resolve_event(db, "mr_immunotherapy_placed")
            # Explicit successor inherits all earlier table/capability probes.
            revisions = ["0080_admin_email"]
        if revisions == ["0080_admin_email"]:
            revisions = ["0079_order_notifications"]
        if revisions == ["0079_order_notifications"]:
            db.execute(text("SELECT id,kind,order_id,user_id,mr_id,payload_ciphertext FROM order_notification_origins LIMIT 0"))
            db.execute(text("SELECT id,kind,order_id,source_key,event,placer_user_id,placer_mr_id,created_at,payload_ciphertext FROM order_notification_events LIMIT 0"))
            db.execute(text('SELECT id,event_id,user_id,"read",created_at FROM order_notification_alerts LIMIT 0'))
            db.execute(text("SELECT id,event_id,user_id,channel,status,category,configuration_id,configuration_version,template_id,template_version,destination_index,lease_token,lease_until,created_at,updated_at FROM order_notification_deliveries LIMIT 0"))
            db.execute(text("SELECT id,channel,event_key,name,enabled,version,subject,html,text,dlt_id,provider_template,language,parameters,created_by,updated_by FROM order_event_templates LIMIT 0"))
            revisions = ["0078_reserve_movements"]
        if revisions == ["0078_reserve_movements"]:
            db.execute(text('SELECT id,reserve_id,movement_id,location_id,delta,"before","after" FROM in_house_postings LIMIT 0'))
            db.execute(text("SELECT reserve_movement_id FROM inventory_lots LIMIT 0"))
            revisions = ["0077_settlements"]
        if revisions == ["0077_settlements"]:
            db.execute(text("SELECT id,actor_id,mr_id,date,created_at,payload_ciphertext FROM settlement_batches LIMIT 0"))
            db.execute(text("SELECT id,batch_id,kind,order_id,payload_ciphertext,verified_at,verified_by FROM settlement_entries LIMIT 0"))
            db.execute(text("SELECT id,actor_id,mr_id,created_at,payload_ciphertext FROM settlement_rejections LIMIT 0"))
            revisions = ["0076_in_house_stock"]
        if revisions == ["0076_in_house_stock"]:
            db.execute(text("SELECT id,actor_id,event_id,created_at,payload_ciphertext FROM in_house_stock LIMIT 0"))
            db.execute(text("SELECT key,actor_id,digest,payload_ciphertext FROM in_house_stock_requests LIMIT 0"))
            revisions = ["0075_shipments"]
        if revisions == ["0075_shipments"]:
            revisions = ["0074_business_numbers"]
        if revisions == ["0074_business_numbers"]:
            db.execute(text("SELECT code FROM allergen_products LIMIT 0"))
            db.execute(text("SELECT last_value,is_called FROM allergen_number_seq LIMIT 0"))
            db.execute(text("SELECT last_value,is_called FROM staff_employee_number_seq LIMIT 0"))
            revisions = ["0073_order_decisions"]
        if revisions == ["0073_order_decisions"]:
            db.execute(text("SELECT status,version,snapshot_ciphertext FROM spt_orders LIMIT 0"))
            db.execute(text("SELECT status,version,snapshot_ciphertext FROM lupin_orders LIMIT 0"))
            revisions = ["0072_imm_approved_status"]
        if revisions == ["0072_imm_approved_status"]:
            # Only the existing status CHECK vocabulary changes. Retain audit,
            # order, inventory, identity and configuration predecessor probes.
            revisions = ["0071_order_review_audit"]
        if revisions == ["0071_order_review_audit"]:
            db.execute(text("SELECT created_at,updated_at FROM immunotherapy_orders LIMIT 0"))
            revisions = ["0070_mr_account_numbers"]
        if revisions == ["0070_mr_account_numbers"]:
            db.execute(text("SELECT last_value,is_called FROM mr_login_number_seq LIMIT 0"))
            revisions = ["0069_workspace_permissions"]
        if revisions == ["0069_workspace_permissions"]:
            revisions = ["0068_category_description"]
        feature_revisions = revisions
        if revisions == ["0068_category_description"]:
            db.execute(text("SELECT description FROM product_categories LIMIT 0"))
            revisions = ["0067_inventory_adjustments"]
        if revisions == ["0067_inventory_adjustments"]:
            db.execute(text("SELECT id,product_id,location_id,direction,quantity,actor_id,event_id,payload_ciphertext FROM inventory_adjustments LIMIT 0"))
            db.execute(text("SELECT key,actor_id,digest,payload_ciphertext FROM inventory_adjustment_requests LIMIT 0"))
            db.execute(text("SELECT adjustment_id FROM inventory_lots LIMIT 0"))
            revisions = ["0066_spt_registration_owner"]
        if revisions == ["0066_spt_registration_owner"]:
            db.execute(text("SELECT owner_mr_id FROM spt_patients LIMIT 0"))
            revisions = ["0065_lupin_orders"]
        if revisions == ["0065_lupin_orders"]:
            db.execute(text("SELECT snapshot_ciphertext,version FROM lupin_orders LIMIT 0"))
            db.execute(text("SELECT patient_id,position FROM lupin_order_patients LIMIT 0"))
            db.execute(text("SELECT response_ciphertext FROM lupin_requests LIMIT 0"))
            db.execute(text("SELECT file_id FROM lupin_attachments LIMIT 0"))
            db.execute(text("SELECT lupin_owner_id,lupin_name_ciphertext FROM files LIMIT 0"))
            revisions = ["0064_procurement_documents"]
        if revisions == ["0064_procurement_documents"]:
            from app.services.procurement_documents import crypto_for
            crypto_for(db)
            db.execute(text("SELECT event_id,po_id,pr_id,record_version,payload_ciphertext FROM procurement_documents LIMIT 0"))
            db.execute(text("SELECT payload_ciphertext FROM purchase_order_audit LIMIT 0"))
            revisions = ["0063_spt_orders"]
        if revisions == ["0063_spt_orders"]:
            db.execute(text("SELECT snapshot_ciphertext,version,source_id FROM spt_orders LIMIT 0"))
            db.execute(text("SELECT snapshot_ciphertext FROM spt_patients LIMIT 0"))
            db.execute(text("SELECT response_ciphertext FROM spt_requests LIMIT 0"))
            db.execute(text("SELECT position,master_patient_id,spt_patient_id FROM spt_order_patients LIMIT 0"))
            revisions = ["0062_kits_orders"]
        if revisions == ["0062_kits_orders"]:
            db.execute(text("SELECT snapshot_ciphertext,version FROM kits_orders LIMIT 0"))
            db.execute(text("SELECT response_ciphertext FROM kits_requests LIMIT 0"))
            db.execute(text("SELECT kits_owner_id,kits_name_ciphertext FROM files LIMIT 0"))
            revisions = ["0061_immunotherapy_orders"]
        if revisions == ["0061_immunotherapy_orders"]:
            db.execute(text("SELECT snapshot_ciphertext,version FROM immunotherapy_orders LIMIT 0"))
            db.execute(text("SELECT response_ciphertext FROM immunotherapy_requests LIMIT 0"))
            db.execute(text("SELECT last_value,is_called FROM staff_account_number_seq LIMIT 0"))
            revisions = ["0059_staff_unified_access"]
            feature_revisions = revisions
        if revisions == ["0060_staff_account_numbers"]:
            db.execute(text("SELECT last_value,is_called FROM staff_account_number_seq LIMIT 0"))
            revisions = ["0059_staff_unified_access"]
            feature_revisions = revisions
        if revisions == ["0059_staff_unified_access"]:
            db.execute(text("SELECT role_resolution_required,login_identifiers_ready FROM staff_profiles LIMIT 0"))
            db.execute(text("SELECT identifier_index,user_id FROM staff_login_identifiers LIMIT 0"))
        if revisions in (["0058_master_numbers"], ["0059_staff_unified_access"]):
            db.execute(text('SELECT "doctorNumber" FROM doctor_directory LIMIT 0'))
            db.execute(text("SELECT p.last_value,d.last_value,m.last_value FROM patient_number_seq p, doctor_number_seq d, mr_login_number_seq m LIMIT 0"))
        if revisions in (["0057_staff_employee_code"], ["0058_master_numbers"], ["0059_staff_unified_access"]):
            db.execute(text("SELECT employee_code FROM staff_profiles LIMIT 0"))
        if revisions in (["0055_mr_staff_managers"], ["0056_staff_business_roles"], ["0057_staff_employee_code"], ["0058_master_numbers"], ["0059_staff_unified_access"]):
            db.execute(text('SELECT "reportingStaffId", reporting_staff_name_ciphertext FROM mr_directory LIMIT 0'))
            feature_revisions = ["0054_modern_email_tests"]
        if feature_revisions in (["0044_purchase_received"], ["0045_pr_batch_numbers"], ["0046_live_inventory"], ["0047_languages"], ["0048_language_unicode"], ["0047_stock_products"], ["0049_product_language_merge"], ["0050_opening_stock"], ["0051_headquarter_areas"], ["0051_mr_zones"], ["0052_hq_mr_zones_merge"], ["0053_email_invitations"], ["0054_modern_email_tests"]):
            from app.services.purchase_received_crypto import ReceiptCrypto
            ReceiptCrypto(get_settings())
            db.execute(text("SELECT payload_ciphertext FROM purchase_receipts LIMIT 0"))
        if feature_revisions in (["0045_pr_batch_numbers"], ["0046_live_inventory"], ["0047_languages"], ["0048_language_unicode"], ["0047_stock_products"], ["0049_product_language_merge"], ["0050_opening_stock"], ["0051_headquarter_areas"], ["0051_mr_zones"], ["0052_hq_mr_zones_merge"], ["0053_email_invitations"], ["0054_modern_email_tests"]):
            from app.services.pr_batches import settings_row, policy_data
            # Presence alone cannot establish readiness: verify the explicit
            # initial marker or a readable, valid saved policy without writing,
            # allocating numbers or issuing a policy token. Inventory retains
            # this feature and must validate it at its successor revision.
            policy_data(settings_row(db), ReceiptCrypto(get_settings()))
            db.execute(text("SELECT scope, value FROM pr_batch_counters LIMIT 0"))
            db.execute(text("SELECT key, actor_id, payload_ciphertext FROM pr_batch_allocations LIMIT 0"))
        if feature_revisions in (["0046_live_inventory"], ["0047_languages"], ["0048_language_unicode"], ["0047_stock_products"], ["0049_product_language_merge"], ["0050_opening_stock"], ["0051_headquarter_areas"], ["0051_mr_zones"], ["0052_hq_mr_zones_merge"], ["0053_email_invitations"], ["0054_modern_email_tests"]):
            db.execute(text("SELECT id, receipt_id, line_id, product_id, origin_id, accepted, payload_ciphertext FROM inventory_lots LIMIT 0"))
            db.execute(text("SELECT lot_id, location_id, quantity FROM inventory_balances LIMIT 0"))
            db.execute(text("SELECT receipt_id, version, initialized_at FROM inventory_receipt_states LIMIT 0"))
            db.execute(text("SELECT id, source_id, destination_id, actor_id, event_id, created_at, payload_ciphertext FROM inventory_movements LIMIT 0"))
            db.execute(text("SELECT id, source_key, lot_id, location_id, movement_id, actor_id, created_at, delta, before, after FROM inventory_postings LIMIT 0"))
            db.execute(text("SELECT key, actor_id, digest, payload_ciphertext FROM inventory_requests LIMIT 0"))
        db.execute(text("SELECT channel, version FROM communication_channels LIMIT 0"))
        if feature_revisions in (["0047_stock_products"], ["0049_product_language_merge"], ["0050_opening_stock"], ["0051_headquarter_areas"], ["0051_mr_zones"], ["0052_hq_mr_zones_merge"], ["0053_email_invitations"], ["0054_modern_email_tests"]):
            db.execute(text("SELECT id, payload_ciphertext, name_key, status, version, deleted_at FROM combo_products LIMIT 0"))
            db.execute(text("SELECT id, product_id, version, event_id, actor_id, created_at, payload_ciphertext FROM combo_product_revisions LIMIT 0"))
            db.execute(text("SELECT revision_id, allergen_id, quantity FROM combo_product_members LIMIT 0"))
            db.execute(text("SELECT id, product_id, revision_id, location_id, quantity, event_id, actor_id, created_at, payload_ciphertext FROM product_assemblies LIMIT 0"))
            db.execute(text("SELECT key, actor_id, digest, payload_ciphertext FROM product_requests LIMIT 0"))
            db.execute(text("SELECT combo_id, assembly_id FROM inventory_lots LIMIT 0"))
        if feature_revisions in (["0047_languages"], ["0048_language_unicode"], ["0049_product_language_merge"], ["0050_opening_stock"], ["0051_headquarter_areas"], ["0051_mr_zones"], ["0052_hq_mr_zones_merge"], ["0053_email_invitations"], ["0054_modern_email_tests"]):
            db.execute(text("SELECT id, name, version, created_by, updated_by, created_at, updated_at, deleted_at, deleted_by FROM languages LIMIT 0"))
        if feature_revisions in (["0050_opening_stock"], ["0051_headquarter_areas"], ["0051_mr_zones"], ["0052_hq_mr_zones_merge"], ["0053_email_invitations"], ["0054_modern_email_tests"]):
            db.execute(text("SELECT id, source_id, row_id, actor_id, event_id, created_at, payload_ciphertext FROM opening_stock LIMIT 0"))
            db.execute(text("SELECT key, actor_id, digest, payload_ciphertext FROM opening_stock_requests LIMIT 0"))
            db.execute(text("SELECT opening_id FROM inventory_lots LIMIT 0"))
            db.execute(text("SELECT id FROM inventory_balances LIMIT 0"))
            db.execute(text("SELECT id, language_id, version, action, actor_id, at, before_name, after_name, event_id FROM language_changes LIMIT 0"))
        # Keep the incoming MR-specific readiness probe at the reconciled head.
        if feature_revisions in (["0051_mr_zones"], ["0052_hq_mr_zones_merge"], ["0053_email_invitations"], ["0054_modern_email_tests"]):
            db.execute(text("SELECT mr_id, zone_id, position, zone_name FROM mr_zone_assignments LIMIT 0"))
        db.execute(text("SELECT id, channel, type, version, is_default, payload_ciphertext, secret_ciphertext, created_by, updated_by FROM communication_configurations LIMIT 0"))
        db.execute(text(
            "SELECT username, system_role, identity_version, is_protected_system_admin FROM users LIMIT 0"
        ))
        for table in ("mr_profiles", "patients", "files", "download_grants",
                      "login_attempts", "audit_events"):
            db.execute(text(f"SELECT 1 FROM {table} LIMIT 0"))
        db.execute(text(
            "SELECT family_expires_at, persistent, session_id, consumed_at, replaced_by_id "
            "FROM refresh_sessions LIMIT 0"
        ))
        db.execute(text(
            "SELECT id, status, token_version, identity_version, expires_at "
            "FROM auth_sessions LIMIT 0"
        ))
        db.execute(text("SELECT session_id, reason FROM audit_events LIMIT 0"))
        if feature_revisions in (["0053_email_invitations"], ["0054_modern_email_tests"]):
            from app.services.email_delivery import MailCrypto
            MailCrypto(get_settings())
            db.execute(text("SELECT password_setup_required FROM users LIMIT 0"))
            db.execute(text("SELECT recipient_ciphertext, recipient_index, status, template_version FROM email_attempts LIMIT 0"))
            from app.services.email_templates import resolve_event
            resolve_event(db, "password_recovery")
            resolve_event(db, "account_invitation")
            if feature_revisions == ["0054_modern_email_tests"]:
                resolve_event(db, "mr_invitation")
        db.execute(text("SELECT hostname, kind, version, active, challenge, verification_expires_at FROM domain_policies LIMIT 0"))
        db.execute(text("SELECT id, permissions, version, created_by, updated_by, deleted_at, deleted_by FROM custom_roles LIMIT 0"))
        db.execute(text(
            "SELECT user_id, name_ciphertext, email_ciphertext, phone_ciphertext, "
            "email_index, version, custom_role_id, workspace_login_enabled, designation_id, "
            "deleted_at, deleted_by FROM staff_profiles LIMIT 0"
        ))
        db.execute(text(
            "SELECT id, name, status, version, created_by, updated_by, "
            "created_at, updated_at, deleted_at, deleted_by FROM zones LIMIT 0"
        ))
        db.execute(text(
            "SELECT id, name, status, version, created_by, updated_by, "
            "created_at, updated_at, deleted_at, deleted_by FROM courier_partners LIMIT 0"
        ))
        db.execute(text(
            "SELECT id, name, address, pincode, country_code, state, city, status, version, created_by, updated_by, "
            "created_at, updated_at, deleted_at, deleted_by FROM storage_locations LIMIT 0"
        ))
        db.execute(text(
            'SELECT id, name, "shortName", status, version, created_by, updated_by, '
            'created_at, updated_at, deleted_at, deleted_by FROM designations LIMIT 0'
        ))
        db.execute(text(
            "SELECT id, name, state_code, status, version, created_by, updated_by, "
            "created_at, updated_at, deleted_at, deleted_by FROM headquarters LIMIT 0"
        ))
        db.execute(text('SELECT id, hq, "zoneId", designation_id, "reportingManagerId", "dialCountry_ciphertext", version, deleted_at FROM mr_directory LIMIT 0'))
        db.execute(text(
            'SELECT id, "mrId", "registrationNumber", "contactRequirement", "orderDiscount", '
            '"daysLimit", "paymentLimit", verification, version, created_by, updated_by, deleted_at, deleted_by FROM doctor_directory LIMIT 0'
        ))
        db.execute(text("SELECT identifier, user_id FROM account_identifier_reservations LIMIT 0"))
        db.execute(text(
            'SELECT id, "mrId", "startYear", "endYear", q1, q2, q3, q4, annual_target, status, version, '
            'created_by, updated_by, deleted_at, deleted_by FROM sales_targets LIMIT 0'
        ))
        db.execute(text(
            'SELECT id, code, name_ciphertext, gender_ciphertext, phone_ciphertext, "dialCountry_ciphertext", '
            'email_ciphertext, "dateOfBirth_ciphertext", "doctorId", "instructionsLanguage_ciphertext", '
            'duplicate_identity_index, status, created_by, updated_by, created_at, updated_at, '
            'deleted_at, deleted_by FROM patient_directory LIMIT 0'
        ))
    except Exception:
        raise HTTPException(status_code=503, detail="Service unavailable") from None
    return {"status": "ready"}
