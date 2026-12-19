"""Combination pricing only. Retired material/count endpoints are not exposed."""
import uuid
from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy.orm import Session
from typing import Literal
from app.api.deps import operation_router
from app.db.session import get_db
from app.services.auth import Identity
from app.services import combination_pricing, combination_rules
from app.schemas.combination_pricing import (
    CombinationGenerate, CombinationSave, CombinationPage, CombinationResult,
    CombinationHistory, CombinationAllergenPage, CombinationCategoryPage,
    CombinationSavedPage, CombinationSavedRule, CombinationStatusInput,
    CombinationStatusResult, CombinationStatusHistory,
    CombinationSavedGroupPage, CombinationSavedGroupDetails,
    PricingScopeCategories, CombinationBulkGenerate, CombinationBulkSave,
    CombinationBulkPage, CombinationBulkResult, AllergenType, CombinationSavedCategories,
    CombinationSavedAllergens,
)
from app.schemas.immunotherapy_extract import Dosage
from app.schemas.pricing_transfer import PricingTransferReview, PricingTransferResult, PricingTransferRecovery
from app.services import pricing_transfer
from app.services.downloads import server_record
from app.api.v1.locations import read_file as read_master_file, UPLOAD
from app.services.locations import LocationError

router = APIRouter(prefix="/admin/pricing-rules", tags=["IT Pricing Rules"])
manager = operation_router("pricing_rule", {
    **dict.fromkeys(("scope_categories", "bulk_generate", "saved_combination_groups", "saved_categories",
                     "saved_allergens", "saved_combination_group_details", "saved_combination_rules",
                     "saved_combination_rule", "categories", "allergens", "generate"), None),
    "export_rules": "export", "sample_rules": "import", "review_rules": "import",
    "import_rules": "import", "recover_rules": "import", "bulk_save": "edit", "save": "edit",
    "combination_rule_status": "status", "combination_rule_status_history": "history", "history": "history",
})

TRANSFER_DOWNLOAD = {200: {"content": {
    "text/csv": {"schema": {"type": "string", "format": "binary"}},
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
        "schema": {"type": "string", "format": "binary"}}}}}


def transfer_download(db, actor, initiation_id, format, operation, data):
    evidence = server_record(db, actor, initiation_id, "pricing_rules", operation, format.upper())
    return Response(data, media_type="text/csv; charset=utf-8" if format == "csv" else
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="evexia-pricing-rules-{"latest-recorded" if operation == "export" else "template"}.{format}"',
                             "X-Download-Log": str(evidence["id"]), "Cache-Control": "no-store",
                             "X-Content-Type-Options": "nosniff"})


@router.get("/combinations/export", operation_id="exportExactPricingRules",
            responses={200: {"description": "Latest recorded revision per exact key, not necessarily effective today. Maximum 1,000 matching rules.",
                             "content": {"text/csv": {"schema": {"type": "string", "format": "binary"}}}}})
def export_rules(query: str = Query("", max_length=100),
                 status: Literal["all", "active", "inactive"] = "all",
                 dosage: Dosage | None = None, categoryId: uuid.UUID | None = None,
                 allergenId: uuid.UUID | None = None,
                 actor: Identity = Depends(manager), db: Session = Depends(get_db),
                 initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    return transfer_download(db, actor, initiation_id, "csv", "export",
        pricing_transfer.export(db, actor, query, status, dosage, categoryId, allergenId))


@router.get("/combinations/sample", operation_id="downloadPricingRulesSample", responses=TRANSFER_DOWNLOAD)
def sample_rules(format: Literal["csv", "xlsx"] = "csv",
                 actor: Identity = Depends(manager), db: Session = Depends(get_db),
                 initiation_id: uuid.UUID | None = Header(None, alias="X-Download-Initiation")):
    return transfer_download(db, actor, initiation_id, format, "template", pricing_transfer.sample(db, actor, format))


async def transfer_bytes(request):
    try:
        return await read_master_file(request)
    except LocationError as exc:
        combination_pricing.fail(exc.message, "transfer_file", exc.status)


@router.post("/combinations/import/review", response_model=PricingTransferReview,
             operation_id="reviewPricingRulesImport", openapi_extra=UPLOAD)
async def review_rules(request: Request, filename: str = Query(min_length=1, max_length=200),
                       actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return pricing_transfer.transfer(db, actor, await transfer_bytes(request), filename)


@router.post("/combinations/import/commit", response_model=PricingTransferResult,
             operation_id="commitPricingRulesImport", openapi_extra=UPLOAD)
async def import_rules(request: Request, filename: str = Query(min_length=1, max_length=200),
                       digest: str = Query(pattern=r"^[a-f0-9]{64}$"), confirm: bool = Query(),
                       idempotencyKey: uuid.UUID = Query(),
                       actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    if not confirm:
        combination_pricing.fail("Explicit confirmation is required.", "transfer_confirmation", 422)
    return pricing_transfer.transfer(db, actor, await transfer_bytes(request), filename, digest, idempotencyKey)


@router.post("/combinations/import/recover", response_model=PricingTransferResult,
             operation_id="recoverPricingRulesImport")
def recover_rules(body: PricingTransferRecovery, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return pricing_transfer.recover(db, actor, body.idempotencyKey)


@router.get("/combinations/scope-categories", response_model=PricingScopeCategories,
            operation_id="listPricingScopeCategories")
def scope_categories(query: str = Query("", max_length=100),
                     offset: int = Query(0, ge=0, le=1000000), limit: int = Query(100, ge=1, le=100),
                     actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_pricing.scope_categories(db, actor, query, offset, limit)


@router.post("/combinations/bulk-generate", response_model=CombinationBulkPage,
             operation_id="generateBulkCombinationPricingRows")
def bulk_generate(body: CombinationBulkGenerate, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_pricing.generate(db, actor, body)


@router.post("/combinations/bulk-save", response_model=CombinationBulkResult,
             operation_id="saveBulkCombinationPricingBatch")
def bulk_save(body: CombinationBulkSave, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_pricing.save(db, actor, body)


@router.get("/combinations/groups", response_model=CombinationSavedGroupPage, operation_id="listSavedCombinationGroups")
def saved_combination_groups(query: str = Query("", max_length=100),
                             status: Literal["all", "active", "inactive"] = "all",
                             dosage: Dosage | None = None, categoryId: uuid.UUID | None = None,
                             allergenId: uuid.UUID | None = None,
                             offset: int = Query(0, ge=0, le=1000000), limit: int = Query(10, ge=1, le=100),
                             actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_rules.grouped_listing(db, actor, query, status, offset, limit, dosage, categoryId, allergenId)


@router.get("/combinations/saved-categories", response_model=CombinationSavedCategories,
            operation_id="listSavedPricingCategories")
def saved_categories(query: str = Query("", max_length=100),
                     offset: int = Query(0, ge=0, le=1000000), limit: int = Query(50, ge=1, le=100),
                     actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_rules.saved_categories(db, actor, query, offset, limit)


@router.get("/combinations/saved-allergens", response_model=CombinationSavedAllergens,
            operation_id="listSavedPricingAllergens")
def saved_allergens(query: str = Query("", max_length=100),
                    categoryId: uuid.UUID | None = None,
                    offset: int = Query(0, ge=0, le=1000000), limit: int = Query(50, ge=1, le=100),
                    actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_rules.saved_allergens(db, actor, query, offset, limit, categoryId)


@router.get("/combinations/groups/{category_id}/{dosage}", response_model=CombinationSavedGroupDetails,
            operation_id="getSavedCombinationGroupDetails")
def saved_combination_group_details(category_id: uuid.UUID, dosage: Dosage,
                                    query: str = Query("", max_length=100),
                                    status: Literal["all", "active", "inactive"] = "all",
                                    allergenId: uuid.UUID | None = None,
                                    offset: int = Query(0, ge=0, le=1000000), limit: int = Query(10, ge=1, le=100),
                                    actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_rules.group_details(db, actor, category_id, dosage, query, status, offset, limit, allergenId)


@router.get("/combinations/rules", response_model=CombinationSavedPage, operation_id="listSavedCombinationRules")
def saved_combination_rules(query: str = Query("", max_length=100),
                            status: Literal["all", "active", "inactive"] = "all",
                            offset: int = Query(0, ge=0, le=1000000), limit: int = Query(10, ge=1, le=100),
                            actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_rules.listing(db, actor, query, status, offset, limit)


@router.get("/combinations/rules/{record_id}", response_model=CombinationSavedRule, operation_id="getSavedCombinationRule")
def saved_combination_rule(record_id: uuid.UUID, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_rules.detail(db, actor, record_id)


@router.post("/combinations/rules/{record_id}/status", response_model=CombinationStatusResult, operation_id="changeCombinationRuleStatus")
def combination_rule_status(record_id: uuid.UUID, body: CombinationStatusInput,
                            actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_rules.change_status(db, actor, record_id, body)


@router.get("/combinations/rules/{record_id}/status-history", response_model=CombinationStatusHistory, operation_id="getCombinationRuleStatusHistory")
def combination_rule_status_history(record_id: uuid.UUID, offset: int = Query(0, ge=0, le=1000000),
                                   limit: int = Query(25, ge=1, le=100),
                                   actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_rules.history(db, actor, record_id, offset, limit)


@router.get("/combinations/categories", response_model=CombinationCategoryPage, operation_id="listCombinationPricingCategories")
def categories(query: str = Query("", max_length=100), offset: int = Query(0, ge=0, le=1000000),
               limit: int = Query(50, ge=1, le=100),
               actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_pricing.categories(db, actor, query, offset, limit)


# Keep the query-form reader compatible with staged API clients. The published
# pathname contract remains canonical for the portal and existing listeners.
@router.get("/combinations/allergens", response_model=CombinationAllergenPage, include_in_schema=False)
@router.get("/combinations/allergens/{category_id}", response_model=CombinationAllergenPage, operation_id="listCombinationPricingAllergens")
def allergens(category_id: uuid.UUID, query: str = Query("", max_length=100),
              size: int = Query(1, ge=1, le=3), allergenType: AllergenType = "both",
              offset: int = Query(0, ge=0, le=1000000), limit: int = Query(50, ge=1, le=100),
              actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    if size > 1 and allergenType != "both":
        combination_pricing.fail("Allergen type targets apply only to individual rules.", "type", 422)
    return combination_pricing.allergens(db, actor, category_id, query, offset, limit, size, allergenType)


@router.post("/combinations/generate", response_model=CombinationPage, operation_id="generateCombinationPricingRows")
def generate(body: CombinationGenerate, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_pricing.generate(db, actor, body)


@router.post("/combinations/save", response_model=CombinationResult, operation_id="saveCombinationPricingBatch")
def save(body: CombinationSave, actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_pricing.save(db, actor, body)


@router.get("/combinations/history", response_model=CombinationHistory, include_in_schema=False)
@router.get("/combinations/history/{category_id}", response_model=CombinationHistory, operation_id="getCombinationPricingHistory")
def history(category_id: uuid.UUID, dosage: Dosage, memberKey: str = Query("", max_length=110),
            offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
            actor: Identity = Depends(manager), db: Session = Depends(get_db)):
    return combination_pricing.history(db, actor, category_id, dosage, memberKey, offset, limit)
