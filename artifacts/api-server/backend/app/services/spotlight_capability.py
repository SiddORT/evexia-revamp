"""Transaction-local consent admission; never infer absence from a SQL failure."""
from sqlalchemy import select, text
from app.db.spotlight_consent_models import (
    Disclosure, Presentation, ConsentBatch, ConsentGroup, ConsentItem, ConsentDecision, ConsentEvent,
)
from app.db.spotlight_revision_models import (
    TestimonialRevision, TestimonialEditReceipt, DoctorDownloadBinding, DoctorDownloadHistoryEpoch,
    TestimonialDeletion,
)
from app.services.file_policy import FileError

TABLES = (Disclosure, Presentation, ConsentBatch, ConsentGroup, ConsentItem, ConsentDecision, ConsentEvent)
REVISION_TABLES = (TestimonialRevision, TestimonialEditReceipt, DoctorDownloadBinding, DoctorDownloadHistoryEpoch)
# Reviewed independent Allergy Results ancestry adds no Spotlight persistence.
# Keep exact revision sets: unknown successors must not inherit absence admission.
CONSENT_ABSENT_REVISIONS = (
    {"0134_spotlight_category_merge"}, {"0135_allergy_results"}, {"0136_mr_reporting_admin"},
)
# Migration-owned structural minima: primary, foreign, unique and CHECK guards.
# Do not mistake a collection of empty lookalike tables for activated persistence.
CONSTRAINTS = (
    {"p": 1, "f": 1, "c": 3}, {"p": 1, "f": 2, "c": 1},
    {"p": 1, "f": 1, "u": 1, "c": 2}, {"p": 1, "f": 5, "u": 2, "c": 1},
    {"p": 1, "f": 3, "u": 1}, {"p": 1, "f": 1, "u": 1, "c": 3},
    {"p": 1, "f": 2},
)
UNAVAILABLE = (
    "Consent persistence is not active. Saved testimonials remain private and readable; "
    "saved designs, PDFs, consent requests and consent history are unavailable."
)


def broken():
    raise FileError(503, "spotlight_consent_schema",
                    "Consent persistence is incomplete or damaged. Operator review is required; no consent state was assumed.")


def schema_revisions(db):
    exists = db.scalar(text("SELECT to_regclass('alembic_version') IS NOT NULL"))
    return set(db.scalars(text("SELECT version_num FROM alembic_version"))) if exists else set()


def presence(db, models):
    return [db.scalar(text("SELECT to_regclass(:name) IS NOT NULL"), {"name": m.__tablename__}) for m in models]


def available(db):
    # Probe the complete inventory before any optional-table query. No exception
    # handler turns missing columns, permission errors or damaged data into absence.
    present = presence(db, TABLES)
    if not any(present):
        if schema_revisions(db) in CONSENT_ABSENT_REVISIONS and not any(presence(db, REVISION_TABLES)):
            return False
        broken()
    if not all(present):
        broken()
    # A complete installation needs readable columns and its evidence guards,
    # even on a request with no records or no Pending presentations.
    for model, required in zip(TABLES, CONSTRAINTS):
        db.execute(select(*model.__table__.c).limit(0))
        constraints = dict(db.execute(text(
            "SELECT contype, count(*) FROM pg_constraint "
            "WHERE conrelid=to_regclass(:table) AND convalidated GROUP BY contype"
        ), {"table": model.__tablename__}).all())
        if any(constraints.get(kind, 0) < count for kind, count in required.items()):
            broken()
        guards = (
            [("spotlight_presentation_binding", "spotlight_consent_binding"),
             ("spotlight_consent_projection_evidence", "spotlight_consent_projection_guard")]
            if model is Presentation else
            [(f"{model.__tablename__}_immutable", "doctor_spotlight_immutable"),
             (f"{model.__tablename__}_no_truncate", "doctor_spotlight_immutable")]
        )
        if model is ConsentItem:
            guards.append(("spotlight_consent_item_binding", "spotlight_consent_binding"))
        for name, function in guards:
            if not db.scalar(text(
                "SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid "
                "WHERE t.tgrelid=to_regclass(:table) AND t.tgname=:name "
                "AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND p.proname=:function)"
            ), {"table": model.__tablename__, "name": name, "function": function}):
                broken()
    return True


def require(db):
    if not available(db):
        # A deterministic pre-mutation rejection, not an uncertain save outcome.
        raise FileError(409, "spotlight_consent_unavailable", UNAVAILABLE)


def revisions_available(db):
    """Do not let the independently staged editing/download branch break base reads."""
    present = presence(db, REVISION_TABLES)
    if not any(present):
        # Source-known predecessors of the separately staged 0137 branch.
        revisions = schema_revisions(db)
        if revisions in (*CONSENT_ABSENT_REVISIONS, {"0135_testimonial_consent"},
                         {"0136_allergy_consent_merge"}, {"0140_doctor_episodes"}, {"0137_doctor_website"},
                         {"0135_allergy_results", "0135_testimonial_consent"},
                         {"0137_doctor_website", "0136_mr_reporting_admin"}):
            return False
        broken()
    if not all(present) or not all(presence(db, TABLES)):
        broken()
    minima = ({"p": 1, "f": 4, "u": 1, "c": 6}, {"p": 1, "f": 1, "u": 1, "c": 1},
              {"p": 1, "f": 6, "u": 1, "c": 2}, {"p": 1, "c": 1})
    for model, required in zip(REVISION_TABLES, minima):
        db.execute(select(*model.__table__.c).limit(0))
        constraints = dict(db.execute(text(
            "SELECT contype, count(*) FROM pg_constraint "
            "WHERE conrelid=to_regclass(:table) AND convalidated GROUP BY contype"
        ), {"table": model.__tablename__}).all())
        if any(constraints.get(kind, 0) < count for kind, count in required.items()):
            broken()
        for suffix in ("immutable", "no_truncate"):
            if not db.scalar(text(
                "SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid "
                "WHERE t.tgrelid=to_regclass(:table) AND t.tgname=:name "
                "AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND p.proname='doctor_spotlight_immutable')"
            ), {"table": model.__tablename__, "name": f"{model.__tablename__}_{suffix}"}):
                broken()
    for table, name in (("spotlight_revisions", "spotlight_revision_binding"),
                        ("doctor_testimonial_images", "spotlight_revision_media_guard"),
                        ("doctor_download_bindings", "doctor_download_binding_guard")):
        if not db.scalar(text(
            "SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid "
            "WHERE t.tgrelid=to_regclass(:table) AND t.tgname=:name "
            "AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND p.proname=:name)"
        ), {"table": table, "name": name}):
            broken()
    if db.scalar(select(DoctorDownloadHistoryEpoch.started_at).where(DoctorDownloadHistoryEpoch.singleton.is_(True))) is None:
        broken()
    return True


def require_revisions(db):
    require(db)
    if not revisions_available(db):
        raise FileError(409, "spotlight_revision_unavailable",
                        "Testimonial editing and download recording are not active. Saved testimonials remain readable.")


def deletions_available(db):
    """Do not let the additive deletion branch break predecessor reads."""
    present = presence(db, (TestimonialDeletion,))
    if not present[0]:
        revisions = schema_revisions(db)
        if revisions in (*CONSENT_ABSENT_REVISIONS, {"0135_testimonial_consent"},
                         {"0136_allergy_consent_merge"}, {"0137_spotlight_revisions_downloads"},
                         {"0138_reporting_spotlight_merge"}, {"0139_website_source_merge"},
                         {"0140_doctor_episodes"}, {"0141_episodes_source_merge"},
                         {"0137_doctor_website"},
                         {"0135_allergy_results", "0135_testimonial_consent"},
                         {"0137_doctor_website", "0136_mr_reporting_admin"}):
            return False
        broken()
    if not all(presence(db, TABLES)) or not all(presence(db, REVISION_TABLES)):
        broken()
    db.execute(select(*TestimonialDeletion.__table__.c).limit(0))
    constraints = dict(db.execute(text(
        "SELECT contype, count(*) FROM pg_constraint "
        "WHERE conrelid=to_regclass(:table) AND convalidated GROUP BY contype"
    ), {"table": TestimonialDeletion.__tablename__}).all())
    if any(constraints.get(kind, 0) < count for kind, count in {"p": 1, "f": 3}.items()):
        broken()
    for name, function in (("spotlight_deletions_immutable", "doctor_spotlight_immutable"),
                           ("spotlight_deletions_no_truncate", "doctor_spotlight_immutable"),
                           ("spotlight_deletion_binding", "spotlight_deletion_binding")):
        if not db.scalar(text(
            "SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid "
            "WHERE t.tgrelid=to_regclass(:table) AND t.tgname=:name "
            "AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND p.proname=:function)"
        ), {"table": TestimonialDeletion.__tablename__, "name": name, "function": function}):
            broken()
    return True


def require_deletions(db):
    require_revisions(db)
    if not deletions_available(db):
        raise FileError(409, "spotlight_deletion_unavailable",
                        "Testimonial deletion is not active. Saved testimonials remain unchanged.")
