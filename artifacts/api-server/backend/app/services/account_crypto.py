"""Account-specific authenticated encryption and a shared login namespace.

Reuses the directory keyring, never its AAD or blind-index domain. Identifiers
remain exact authored strings; normalization is only for lookup/uniqueness.
"""
import hashlib
import hmac
import logging
from types import SimpleNamespace

from sqlalchemy import func, or_, select, text

from app.core.config import get_settings
from app.services.directory_inventory import DirectoryCryptoError
from app.services.staff_crypto import StaffCrypto


class AccountCryptoError(DirectoryCryptoError):
    message = "Account encryption unavailable; operator review is required."
    status = 503
    code = "account_crypto_unavailable"

    def __init__(self, message=None):
        self.message = message or self.message
        Exception.__init__(self, self.message)


class AccountCrypto(StaffCrypto):
    def __init__(self, settings):
        # Validate this keyring through the established primitive. An unrelated
        # broken Staff key must not disable otherwise valid account sessions.
        try:
            super().__init__(SimpleNamespace(
                staff_encryption_keys=settings.directory_encryption_keys,
                staff_encryption_key_id=settings.directory_encryption_key_id,
                staff_email_index_key=settings.directory_index_key,
                signing_key=settings.signing_key,
            ))
        except Exception:
            raise AccountCryptoError() from None

    @staticmethod
    def aad(record_id, field):
        if field not in ("email", "username"):
            raise AccountCryptoError()
        return f"evexia:account:v1:{record_id}:{field}".encode()

    @staticmethod
    def validate(field, value):
        if value is None:
            return
        maximum = 320 if field == "email" else 32
        if (not isinstance(value, str) or not value or len(value) > maximum
                or value != value.strip() or any(ord(c) < 32 or ord(c) == 127 for c in value)):
            raise AccountCryptoError()

    def encrypt(self, record_id, field, value):
        try:
            self.validate(field, value)
            return None if value is None else StaffCrypto.encrypt(self, record_id, field, value)
        except Exception:
            raise AccountCryptoError() from None

    def decrypt(self, record_id, field, value):
        try:
            result = None if value is None else StaffCrypto.decrypt(self, record_id, field, value)
            self.validate(field, result)
            return result
        except Exception:
            raise AccountCryptoError() from None

    def lookup_index(self, normalized):
        # Same domain for both fields: email/username and historical identifiers
        # share one namespace, rather than permitting cross-column collisions.
        return hmac.new(self.index_key, b"evexia:account:lookup:v1\0" +
                        normalized.encode(), hashlib.sha256).hexdigest()

    def configuration(self):
        # Pin the stable lookup key; adding an encryption key must not invalidate
        # every login. Every field still authenticates against its retained key.
        return self.lookup_index("configuration:v1")


def crypto():
    try:
        return AccountCrypto(get_settings())
    except Exception:
        raise AccountCryptoError() from None


def ready(db):
    engine = db.get_bind().engine
    if (engine.echo or logging.getLogger("sqlalchemy.engine").isEnabledFor(logging.INFO)
            or logging.getLogger("sqlalchemy.engine.Engine").isEnabledFor(logging.INFO)):
        raise AccountCryptoError()
    revisions = db.execute(text("SELECT version_num FROM alembic_version")).scalars().all()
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
        revisions = ["0159_readable_it_document_folders"]
    if revisions == ["0159_readable_it_document_folders"]:
        revisions = ["0158_doctor_my_day"]
    if revisions == ["0158_doctor_my_day"]:
        from app.services.my_day import ready as my_day_ready
        my_day_ready(db)
        revisions = ["0157_best_practice_publication"]
    if revisions == ["0157_best_practice_publication"]:
        revisions = ["0156_best_practices_library"]
    if revisions == ["0156_best_practices_library"]:
        revisions = ["0155_allergy_appointment_rejection"]
    if revisions == ["0155_allergy_appointment_rejection"]:
        revisions = ["0154_pricing_same_date_revisions"]
    if revisions == ["0154_pricing_same_date_revisions"]:
        revisions = ["0153_adjustment_consumption_edits"]
    if revisions == ["0153_adjustment_consumption_edits"]:
        revisions = ["0152_movement_edit"]
    if revisions == ["0152_movement_edit"]:
        revisions = ["0151_manual_consumption"]
    if revisions == ["0151_manual_consumption"]:
        revisions = ["0150_allergen_remark"]
    if revisions == ["0150_allergen_remark"]:
        revisions = ["0149_vendor_split_address"]
    if revisions == ["0149_vendor_split_address"]:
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
    # Exact reviewed successors only; the merge must prove BOTH independent
    # branches before inheriting consent, Allergy Results and all account probes.
    # Runtime compatibility never advances a migration/feature activation target.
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
        consent_required(db)
        revisions = ["0135_allergy_results"]
    if revisions == ["0136_mr_reporting_admin"]:
        from app.services.mr_admin_references import ready as reporting_ready
        reporting_ready(db)
        revisions = ["0135_allergy_results"]
    # These exact additive successors retain the account/encryption contract.
    # Require their own stored fields before inheriting every 0132 probe.
    if revisions == ["0135_allergy_results"]:
        # Exact additive successor only. Inherit every predecessor capability
        # after checking the result columns and retention guards themselves.
        from app.services.allergy_results import ready as results_ready
        results_ready(db)
        revisions = ["0134_spotlight_category_merge"]
    if revisions in (["0133_doctor_spotlight"], ["0133_product_category_tags"],
                     ["0134_spotlight_category_merge"]):
        successor = revisions[0]
        if successor != "0133_product_category_tags":
            db.execute(text("SELECT id,request_id,creator_id,doctor_id,patient_id,category_id,dosage,"
                            "outcome,date,rating,payload_ciphertext,created_at FROM doctor_testimonials LIMIT 0"))
            db.execute(text("SELECT id,creator_id,doctor_id,patient_id,testimonial_id,slot,object_key,"
                            "content_type,state,scanner_status,size,checksum,created_at "
                            "FROM doctor_testimonial_images LIMIT 0"))
        if successor != "0133_doctor_spotlight":
            db.execute(text("SELECT id,name,normalized_key FROM product_category_tags LIMIT 0"))
            db.execute(text("SELECT category_id,tag_id,position FROM product_category_tag_assignments LIMIT 0"))
        revisions = ["0132_stellergo_library"]
    # Explicitly reviewed successors do not alter account storage or its anchors.
    # 0041 adds only Storage Location geography; 0042 changes catalogue rates,
    # not account ciphertext/index contracts. Never infer future compatibility.
    if revisions not in (
        ["0035_account_identifiers"], ["0036_reference_privacy"],
        ["0037_domain_admission"], ["0038_purchase_orders"],
        ["0039_communication"], ["0040_po_tax_basis"], ["0041_location_geography"],
        ["0042_rate_hundredths"],
        ["0043_email_templates"],
        # Additive PR tables leave the account ciphertext/index anchors unchanged.
        ["0044_purchase_received"],
        # Batch-only additive policy/counters do not change account encryption.
        ["0045_pr_batch_numbers"],
        # Additive inventory has no account fields or configuration anchors.
        ["0046_live_inventory"],
        # Name-only language catalogue/history leave account anchors unchanged.
        ["0047_languages"],
        # Language Unicode index only; no account storage/anchor changes.
        ["0048_language_unicode"],
        # Reviewed product-only branch and its language-history merge preserve
        # all account ciphertext/anchors. No arbitrary future schemas accepted.
        ["0047_stock_products"], ["0049_product_language_merge"],
        # Physical opening sources preserve account encryption and anchors.
        ["0050_opening_stock"],
        # Nullable HQ zone links and child areas change no account anchors.
        ["0051_headquarter_areas"],
        # MR assignment links and the no-op reconciliation preserve anchors too.
        ["0051_mr_zones"], ["0052_hq_mr_zones_merge"],
        # Email evidence uses its own AAD/index domain and unchanged account keys.
        ["0053_email_invitations"],
        # Reviewed template presentation/test-evidence successor changes no
        # account ciphertext, blind indexes, reservations or encryption anchors.
        ["0054_modern_email_tests"],
        # Nullable Staff manager references/snapshots leave account anchors intact.
        ["0055_mr_staff_managers"],
        # Reviewed Staff business-label widening changes no account identifiers,
        # lookup keys, reservations, login roles or encryption anchors.
        ["0056_staff_business_roles"],
        # Optional Staff business metadata does not alter account identity/keys.
        ["0057_staff_employee_code"],
        ["0058_master_numbers"],
        ["0059_staff_unified_access"],
        # Reviewed sequence/backfill leaves encryption envelopes and keys intact.
        ["0060_staff_account_numbers"],
        ["0061_immunotherapy_orders"],
        ["0062_kits_orders"],
        ["0063_spt_orders"],
        ["0064_procurement_documents"],
        ["0065_lupin_orders"],
        ["0066_spt_registration_owner"],
        # Adjustment metadata uses PR inventory keys, not account anchors.
        ["0067_inventory_adjustments"],
        # Free-text category CHECK relaxation changes no encrypted fields/keys.
        ["0068_category_description"],
        # Explicit catalogue CHECK successor changes no encrypted account fields.
        ["0069_workspace_permissions"],
        ["0070_mr_account_numbers"],
        ["0071_order_review_audit"],
        # Immunotherapy status CHECK expansion changes no account storage/keys.
        ["0072_imm_approved_status"],
        ["0073_order_decisions"],
        ["0074_business_numbers"],
        # Shipment status CHECK expansion changes no account encryption anchors.
        ["0075_shipments"],
        ["0076_in_house_stock"],
        # Additive settlement receipts do not change account anchors.
        ["0077_settlements"],
        ["0078_reserve_movements"],
        # Additive notification events retain account envelopes and anchors.
        ["0079_order_notifications"],
        ["0080_admin_email"],
        ["0081_immunotherapy_alerts"],
        ["0082_order_drafts"],
        ["0083_immunotherapy_batches"],
        ["0084_allergen_expiry"],
        ["0085_placement_email_details"],
        ["0086_it_pricing_rules"],
        ["0086_immunotherapy_extract"],
        ["0087_pricing_rule_categories"],
        ["0088_gst_settings"],
        ["0089_invoice_settings"],
        ["0090_settlement_verification"],
        ["0089_it_material_pricing"],
        ["0091_low_stock_alerts"],
        ["0092_low_stock_cron"],
        ["0093_language_status"],
        ["0094_language_low_stock_merge"],
        ["0093_designation_short_name"],
        ["0092_quantity_hundredths"],
        ["0095_quantity_staged_merge"],
        ["0096_hsn_master"],
        ["0097_hsn_staged_merge"],
        ["0098_opening_corrections"],
        ["0100_applicable_gst"],
        ["0102_category_count_tariffs"],
        # Exact merged ancestry adds tariff/opening/GST and staged low-stock
        # storage plus optional designation labels, never account fields/keys.
        ["0103_tariff_staged_merge"],
        ["0104_combination_pricing"],
        ["0105_combination_staged_merge"],
        ["0106_combination_rule_status"],
        ["0107_combination_status_merge"],
        ["0106_territory_assignments"],
        ["0107_territory_staged_merge"],
        ["0108_doctor_mr_mapping"],
        ["0109_mapping_staged_merge"],
        ["0110_retire_legacy_pricing"],
        ["0111_pricing_retirement_merge"],
        ["0112_settlement_credits"],
        ["0113_credits_staged_merge"],
        ["0114_free_kit_limits"],
        ["0115_free_kit_staged_merge"],
        ["0116_achievement_history"],
        ["0117_history_staged_merge"],
        ["0118_doctor_invitations"], ["0119_doctor_staged_merge"],
        ["0118_patient_doctor_mapping"],
        ["0119_patient_mapping_merge"],
        ["0120_doctor_email_release"], ["0121_doctor_release_merge"],
        # Finished-bottle inventory does not alter account ciphertext or anchors.
        ["0122_it_finished_inventory"], ["0123_finished_staged_merge"], ["0124_it_order_documents"], ["0125_document_staged_merge"],
        ["0126_it_bottle_labels"],
        ["0127_order_cancellation"],
        ["0128_allergy_scheduling"],
        ["0129_stellergo_templates"],
        ["0130_it_shipping_address"],
        ["0131_it_abroad_letter"],
        ["0132_stellergo_library"],
    ):
        raise AccountCryptoError()
    # Check the added capability, then retain every predecessor account probe.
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
        scheduling_ready(db)
        revisions = ["0127_order_cancellation"]
    if revisions == ["0127_order_cancellation"]:
        from app.services.order_cancellation import ready as cancellation_ready
        cancellation_ready(db)
        # The other merged parent adds catalogue grants only, no account fields.
        # Retain label, finished-inventory and all preceding account probes.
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
    # Reviewed release evidence has an independent AAD and inherits all account
    # and directory predecessor probes; no future schema is inferred safe.
    if revisions in (["0120_doctor_email_release"], ["0121_doctor_release_merge"]):
        from app.services.doctor_email_release import ready as release_ready
        release_ready(db)
        revisions = ["0119_patient_mapping_merge"] if revisions == ["0121_doctor_release_merge"] else ["0118_patient_doctor_mapping"]
    # Catalogue-only mapping successors retain predecessor account anchors.
    if revisions in (["0118_patient_doctor_mapping"], ["0119_patient_mapping_merge"]):
        from app.services.patient_mapping import ready as patient_mapping_ready
        patient_mapping_ready(db)
        revisions = ["0119_doctor_staged_merge"] if revisions == ["0119_patient_mapping_merge"] else ["0118_doctor_invitations"]
    if revisions in (["0118_doctor_invitations"], ["0119_doctor_staged_merge"]):
        from app.services.doctor_accounts import ready as doctor_accounts_ready
        doctor_accounts_ready(db)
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
    if revisions in (["0110_retire_legacy_pricing"], ["0111_pricing_retirement_merge"]):
        revisions = ["0109_mapping_staged_merge"] if revisions == ["0111_pricing_retirement_merge"] else ["0108_doctor_mr_mapping"]
    if revisions in (["0108_doctor_mr_mapping"], ["0109_mapping_staged_merge"]):
        from app.services.doctor_mapping import ready as mapping_ready
        mapping_ready(db)
        revisions = ["0106_territory_assignments"] if revisions == ["0108_doctor_mr_mapping"] else ["0107_territory_staged_merge"]
    if revisions in (["0106_territory_assignments"], ["0107_territory_staged_merge"]):
        revisions = ["0107_combination_status_merge"] if revisions == ["0107_territory_staged_merge"] else ["0106_combination_rule_status"]
    if revisions == ["0093_designation_short_name"]:
        revisions = ["0094_language_low_stock_merge"]
    # Both parents of this exact merge retain the same protected identity and
    # lookup configuration. Do not accept intermediate merges or future heads.
    if revisions == ["0107_combination_status_merge"]:
        revisions = ["0105_combination_staged_merge"]
    if revisions == ["0106_combination_rule_status"]:
        revisions = ["0104_combination_pricing"]
    if revisions == ["0105_combination_staged_merge"]:
        revisions = ["0103_tariff_staged_merge"]
    if revisions == ["0104_combination_pricing"]:
        revisions = ["0102_category_count_tariffs"]
    if revisions == ["0103_tariff_staged_merge"]:
        revisions = ["0102_category_count_tariffs"]
    # Only these reviewed opening successors retain the exact 0096 anchors.
    if revisions == ["0102_category_count_tariffs"]:
        revisions = ["0100_applicable_gst"]
    if revisions == ["0100_applicable_gst"]:
        revisions = ["0098_opening_corrections"]
    if revisions == ["0098_opening_corrections"]:
        revisions = ["0096_hsn_master"]
    if revisions == ["0096_hsn_master"]:
        revisions = ["0092_quantity_hundredths"]
    elif revisions == ["0097_hsn_staged_merge"]:
        revisions = ["0095_quantity_staged_merge"]
    current = crypto()
    row = db.execute(text(
        "SELECT configuration_digest, protected_email_index FROM account_crypto_state WHERE id=1"
    )).one_or_none()
    if (row is None or not hmac.compare_digest(row.configuration_digest, current.configuration())
            or not hmac.compare_digest(row.protected_email_index,
                                      current.lookup_index(
                                          "reena.ai20206@gmail.com"
                                          if revisions in (["0080_admin_email"], ["0081_immunotherapy_alerts"], ["0082_order_drafts"], ["0083_immunotherapy_batches"], ["0084_allergen_expiry"], ["0085_placement_email_details"], ["0086_it_pricing_rules"], ["0086_immunotherapy_extract"], ["0087_pricing_rule_categories"], ["0088_gst_settings"], ["0089_invoice_settings"], ["0090_settlement_verification"], ["0089_it_material_pricing"], ["0091_low_stock_alerts"], ["0092_low_stock_cron"], ["0093_language_status"], ["0094_language_low_stock_merge"], ["0092_quantity_hundredths"], ["0095_quantity_staged_merge"])
                                          else "crm-admin@allergyevexia.in"))):
        raise AccountCryptoError()
    return current


def index(db, value):
    # Stored identifiers already passed the PostgreSQL/Python agreement check
    # during migration or before_flush. Lookups never send the identifier to SQL.
    return ready(db).lookup_index(value.lower())


def lookup(db, value):
    from app.db.models import User
    digest = index(db, value)
    return or_(User.email_index == digest, User.username_index == digest)


def read(record_id, field, ciphertext, digest=None):
    if (ciphertext is None) != (digest is None):
        raise AccountCryptoError()
    current = crypto()
    value = current.decrypt(record_id, field, ciphertext)
    if digest is not None and (value is None or not hmac.compare_digest(
            current.lookup_index(value.lower()), digest)):
        raise AccountCryptoError()
    return value


def matching_user_ids(db, query, *, label_only=False):
    """Explicit finite identifier scan; no substring index or credential load."""
    from app.db.models import User
    ready(db)
    rows = db.execute(select(User.id, User.username_ciphertext, User.email_ciphertext,
                             User.username_index, User.email_index).limit(10001)).all()
    if len(rows) > 10000:
        raise AccountCryptoError()
    term = query.lower()
    result = []
    for row in rows:
        username = read(row.id, "username", row.username_ciphertext, row.username_index)
        email = read(row.id, "email", row.email_ciphertext, row.email_index)
        values = [username or email] if label_only else [username, email]
        if any(term in (value or "").lower() for value in values):
            result.append(row.id)
    return result
