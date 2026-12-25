import json
import logging
import uuid
import os
# Freeze the source identity before importing application modules, only for the
# managed development service. Production must not read development metadata.
_managed_development = (os.environ.get("EVEXIA_MANAGED_PREVIEW") == "1"
                        and os.environ.get("APP_ENV", "development") == "development")
if _managed_development:
    from app.core.development_identity import LOADED_IDENTITY
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from app.db import request_timing
from app.api.v1.role_urls import router as role_urls_router
from app.api.v1.communication import router as communication_router
from app.api.v1.email_templates import router as email_templates_router
from app.services.communication_crypto import CommunicationError
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.v1.auth import router as auth_router
from app.api.v1.system import router as system_router
from app.api.v1.domain import router as domain_router
from app.api.v1.files import router as files_router
from app.api.v1.reporting import router as reporting_router
from app.api.v1.staff import router as staff_router
from app.api.v1.zones import router as zones_router
from app.services.zones import ZoneError
from app.api.v1.languages import router as languages_router
from app.services.languages import LanguageError
from app.api.v1.couriers import router as couriers_router
from app.services.couriers import CourierError
from app.api.v1.locations import router as locations_router
from app.services.locations import LocationError
from app.api.v1.designations import router as designations_router
from app.services.designations import DesignationError
from app.api.v1.vendors import router as vendors_router
from app.services.vendors import VendorError
from app.api.v1.sales_targets import router as sales_targets_router
from app.services.sales_targets import SalesTargetError
from app.api.v1.headquarters import router as headquarters_router
from app.services.headquarters import HeadquarterError
from app.api.v1.mrs import router as mrs_router
from app.services.mrs import MRError
from app.services.directory_inventory import DirectoryCryptoError
from app.api.v1.doctors import router as doctors_router
from app.api.v1.patients import router as patients_router
from app.api.v1.history_references import router as history_references_router
from app.api.v1.doctor_patients import router as doctor_patients_router
from app.api.v1.follow_ups import router as follow_ups_router
from app.api.v1.my_day import router as my_day_router
from app.api.v1.doctor_dashboard import router as doctor_dashboard_router
from app.api.v1.spotlight import router as spotlight_router
from app.api.v1.episodes import router as episodes_router
from app.api.v1.patient360 import router as patient360_router
from app.api.v1.symptoms import router as symptoms_router
from app.api.v1.spotlight_consent import router as spotlight_consent_router
from app.api.v1.doctor_profile import router as doctor_profile_router
from app.api.v1.best_practices import admin_router as best_practices_admin_router, doctor_router as best_practices_doctor_router
from app.api.v1.allergy_schedules import router as allergy_schedules_router
from app.services.allergy_schedules import SchedulingUnavailable
from app.api.v1.product_categories import router as product_categories_router
from app.services.product_categories import ProductCategoryError
from app.api.v1.roles import router as roles_router
from app.services.roles import RoleError
from app.services.staff_crypto import StaffError
from app.core.config import get_settings
from app.core.request_limits import RequestSizeLimit, RequestTooLarge, body_limit
from app.services.export_presentation import ExportPreferencesMiddleware
from app.services.auth import AuthError
from app.services.file_policy import FileError
from app.schemas.errors import ErrorEnvelope
from app.schemas.system import HealthStatus

logging.basicConfig(level=logging.INFO, format="%(message)s")
logger = logging.getLogger("evexia.api")
# Uvicorn's default access line includes raw grant URLs. Our structured logger
# below emits only route templates and never query strings or grant tokens.
logging.getLogger("uvicorn.access").disabled = True
from app.api.v1.allergens import router as allergens_router
from app.services.allergens import AllergenError
from app.api.v1.hsn import router as hsn_router
from app.services.hsn import HsnError
from app.api.v1.pricing_rules import router as pricing_rules_router
from app.services.pricing_rules import PricingRuleError
from app.api.v1.purchase_orders import router as purchase_orders_router
from app.services.purchase_orders import POError
from app.api.v1.immunotherapy import router as immunotherapy_router
from app.api.v1.immunotherapy_extract import router as immunotherapy_extract_router
from app.api.v1.gst_settings import router as gst_settings_router
from app.api.v1.invoice_settings import router as invoice_settings_router
from app.api.v1.low_stock_settings import router as low_stock_settings_router
from app.api.v1.kits import router as kits_router
from app.api.v1.spt import router as spt_router
from app.api.v1.lupin import router as lupin_router
from app.api.v1.shipments import router as shipments_router
from app.api.v1.upcoming_dosage import (
    conversion_router as booster_conversion_router,
    mr_router as mr_booster_router,
    router as upcoming_dosage_router,
)
from app.api.v1.order_cancellation import router as order_cancellation_router
from app.services.immunotherapy import ImmError
from app.api.v1.opening_balances import router as opening_balances_router
from app.services.opening_balances import OpeningBalanceError
from app.api.v1.purchase_received import router as purchase_received_router
from app.api.v1.inventory import router as inventory_router
from app.services.purchase_received_crypto import PRError
from app.api.v1.products import router as products_router
from app.api.v1.opening_stock import router as opening_stock_router
from app.api.v1.in_house_stock import router as in_house_stock_router
from app.api.v1.settlements import router as settlements_router
from app.api.v1.order_details_report import router as order_details_report_router
from app.api.v1.mr_report import router as mr_report_router
from app.api.v1.sales_target_report import router as sales_target_report_router
from app.api.v1.mr_mini_dashboard import router as mr_mini_dashboard_router
from app.api.v1.transaction_report import router as transaction_report_router
from app.api.v1.doctors_report import router as doctors_report_router
from app.api.v1.doctor_ledger import router as doctor_ledger_router
from app.api.v1.mr_ledger import router as mr_ledger_router
from app.api.v1.outstanding_payments import router as outstanding_payments_router
from app.api.v1.mr_discount_report import router as mr_discount_report_router
from app.api.v1.profit_loss_report import router as profit_loss_report_router
from app.api.v1.gst_report import router as gst_report_router
from app.api.v1.inventory_reports import router as inventory_reports_router
from app.api.v1.mr_sales import router as mr_sales_router
from app.api.v1.admin_dashboard import router as admin_dashboard_router
from app.api.v1.order_notifications import router as order_notifications_router
from app.api.v1.kit_report import router as kit_report_router
from app.api.v1.territory_sales_report import router as territory_sales_report_router
from app.api.v1.allergen_demand_report import router as allergen_demand_report_router
from app.api.v1.order_drafts import router as order_drafts_router
from app.api.v1.talk_to_data import router as talk_to_data_router
from app.api.v1.inventory_expiry import router as inventory_expiry_router


def error_body(request, status, message, code=None, fields=None):
    return {"error": {
        "code": code or {
            400: "invalid_request", 401: "authentication_required", 403: "access_denied",
            404: "not_found", 409: "conflict", 413: "request_too_large",
            422: "invalid_request", 429: "rate_limited", 503: "service_unavailable",
        }.get(status, "internal_error" if status >= 500 else "request_failed"),
        "message": message, "request_id": getattr(request.state, "request_id", None),
        "fields": fields or [],
    }}


def create_app() -> FastAPI:
    settings = get_settings()
    development_gate = None
    if _managed_development and settings.app_env == "development":
        from app.services.development_gate import DevelopmentGate
        development_gate = DevelopmentGate()
    # Refuse to start with missing/weak signing configuration or unsafe CORS.
    settings.signing_key
    origins = settings.allowed_origins
    settings.bootstrap_hosts
    settings.proxy_peers

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        import asyncio
        stop = asyncio.Event()
        from app.services.immunotherapy_box_worker import run as box_label_run
        workers = [asyncio.create_task(box_label_run(stop), name="immunotherapy-box-label-worker")]
        # The development preview may prepare order documents, but never sends
        # notifications or runs expiry/low-stock work. Production runs them all.
        if not (settings.app_env == "development" and os.environ.get("EVEXIA_PREVIEW_ONLY") == "1"):
            from app.services.order_notification_worker import run
            workers.append(asyncio.create_task(run(stop), name="order-notification-worker"))
            from app.services.notification_reminders import run as reminder_run
            workers.append(asyncio.create_task(reminder_run(stop), name="notification-reminder-worker"))
            from app.services.expiry_worker import run as expiry_run
            workers.append(asyncio.create_task(expiry_run(stop), name="allergen-expiry-worker"))
            from app.services.low_stock_worker import run as low_stock_run
            workers.append(asyncio.create_task(low_stock_run(stop), name="low-stock-worker"))
        try:
            yield
        finally:
            # Finish the current bounded transport call rather than cancel a
            # thread after a potentially accepted handoff. Crash recovery marks
            # durable sending leases unknown, never automatically replays them.
            stop.set()
            for worker in workers:
                await worker

    app = FastAPI(
        title="EVEXIA API", version="1.0.0", lifespan=lifespan,
        docs_url="/api/docs" if settings.app_env != "production" else None,
        redoc_url=None, openapi_url="/api/openapi.json" if settings.app_env != "production" else None,
        responses={status: {"model": ErrorEnvelope} for status in
                   (400, 401, 403, 404, 408, 409, 413, 415, 422, 429, 500, 503)},
    )
    app.include_router(inventory_expiry_router, prefix="/api/v1")
    app.add_middleware(
        CORSMiddleware, allow_origins=origins, allow_credentials=True,
        allow_methods=["GET", "POST", "DELETE"], allow_headers=["Authorization", "Content-Type"],
    )
    app.add_middleware(RequestSizeLimit, max_upload_bytes=settings.max_upload_bytes)
    app.add_middleware(ExportPreferencesMiddleware)

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        request_id = str(uuid.uuid4())
        request.state.request_id = request_id
        timing = request_timing.start()
        try:
            content_length = request.headers.get("content-length")
            is_upload = request.method == "POST" and (
                request.url.path == "/api/v1/files" or (
                    request.url.path.startswith("/api/v1/files/") and request.url.path.endswith("/replacement")
                )
            )
            limit = body_limit(request.method, request.url.path, settings.max_upload_bytes)
            if content_length and (not content_length.isdigit() or int(content_length) > limit):
                response = JSONResponse(error_body(request, 413, "Request too large"), status_code=413)
            else:
                response = await call_next(request)
        except RequestTooLarge:
            response = JSONResponse(error_body(request, 413, "Request too large"), status_code=413)
        except Exception as exc:
            # Tracebacks/provider exception strings can contain SQL parameters,
            # sensitive filenames or URLs; do not emit them in request logs.
            diagnostic = {"event": "unhandled_error", "request_id": request_id}
            if request.url.path == "/api/v1/allergy-tests" or request.url.path.startswith("/api/v1/allergy-tests/"):
                # Type only, never exception text/traceback, SQL or actor details.
                diagnostic["component"] = "allergy_scheduling"
                diagnostic["exception_type"] = type(exc).__name__
            logger.error(json.dumps(diagnostic))
            response = JSONResponse(error_body(request, 500, "Internal server error"), status_code=500)
        response.headers["X-Request-ID"] = request_id
        if getattr(request.state, "file_id", None):
            response.headers["X-File-ID"] = request.state.file_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cache-Control"] = "no-store"
        if settings.app_env == "production":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        logger.info(json.dumps({
            "event": "http_request", "request_id": request_id,
            "method": request.method,
            "path": ("/api/v1/files/grants/[redacted]" if "/files/grants/" in request.url.path else
                     getattr(request.scope.get("route"), "path", "[unmatched]")),
            "status": response.status_code,
            **request_timing.fields(timing),
        }))
        return response

    from app.services.email_templates import EmailTemplateNotFound

    @app.exception_handler(SchedulingUnavailable)
    async def scheduling_unavailable(request: Request, exc: SchedulingUnavailable):
        logger.warning(json.dumps({"event": "scheduling_unavailable",
                                   "request_id": getattr(request.state, "request_id", None),
                                   "reason": exc.reason}))
        return JSONResponse(error_body(request, 503, exc.message, "allergy_scheduling_unavailable"),
                            status_code=503, headers={"Cache-Control": "no-store", "Retry-After": "60"})

    @app.exception_handler(EmailTemplateNotFound)
    async def email_template_missing(request: Request, exc: EmailTemplateNotFound):
        return JSONResponse(error_body(request, 404, exc.detail, "email_template_not_found"),
                            status_code=404)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        return JSONResponse(
            error_body(request, exc.status_code, exc.detail if exc.status_code < 500 else "Service unavailable"),
            status_code=exc.status_code, headers=exc.headers,
        )

    from app.services.stellergo import StellergoError

    @app.exception_handler(StellergoError)
    async def stellergo_error(request: Request, exc: StellergoError):
        return JSONResponse(error_body(request, exc.status_code, exc.detail, "stellergo_unavailable"
                                      if exc.status_code >= 500 else "stellergo_invalid"),
                            status_code=exc.status_code, headers={"Cache-Control": "no-store"})

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        # Do not echo invalid bodies: they may contain passwords or other sensitive values.
        fields = [{"field": ".".join(str(part) for part in err["loc"] if isinstance(part, (str, int))),
                   "code": err["type"]} for err in exc.errors()[:20]]
        if request.url.path.startswith("/api/v1/admin/stellergo"):
            import re
            messages = {
                "missing": "This field is required.",
                "string_too_short": "Enter nonblank text.",
                "string_too_long": "Shorten this text to the documented limit.",
                "string_pattern_mismatch": "Remove unsupported control characters from this text.",
                "too_short": "Choose exactly three languages/translations, and at least one test item.",
                "too_long": "Use exactly three languages/translations and no more than 200 items.",
                "uuid_parsing": "Choose a valid saved language or verified photograph.",
                "extra_forbidden": "This field is not part of a blank template.",
                "value_error": "Choose three distinct languages, distinct rows and exactly the selected language texts for every row.",
            }
            safe_fields = []
            for item in fields:
                field = item["field"]
                # Per-language map keys may be arbitrary invalid input: redact
                # everything except a UUID-shaped language identity.
                field = re.sub(r"(\.texts)(?:\.[^.]+)+", r"\1", field)
                if not re.fullmatch(r"(body(?:\.(?:id|request_id|expected_version|name|heading|language_ids|items|texts|photo_id|\d+))*|query\.(?:limit|offset|query|version|filename)|path\.(?:template_id|asset_id))", field):
                    field = "body"
                safe_fields.append({"field": field, "code": item["code"],
                                    "message": messages.get(item["code"], "Check this field's required format and limit.")})
            fields = safe_fields
        if request.url.path.startswith("/api/v1/admin/invoice-settings"):
            # Neither arbitrary property names nor supplied invoice values may
            # enter error envelopes, generic audit metadata or logs.
            from app.schemas.invoice_settings import InvoiceDetails
            allowed = {f"body.details.{key}" for key in InvoiceDetails.model_fields}
            allowed |= {"body.expected_version", "body.request_id", "body.qr_action", "body.qr_data",
                        "body.qr_data.content_type", "body.qr_data.base64",
                        "query.before_version", "query.limit", "path.version", "path.request_id"}
            fields = [{"field": item["field"] if item["field"] in allowed else "body",
                       "code": item["code"]} for item in fields]
        if request.url.path.startswith("/api/v1/admin/low-stock-settings"):
            allowed = {"body.expected_version", "body.request_id", "body.additional_email", "path.key"}
            fields = [{"field": item["field"] if item["field"] in allowed else "body",
                       "code": item["code"]} for item in fields]
        if request.url.path.startswith("/api/v1/admin/pricing-rules"):
            # Return known locations only, never authored prices or arbitrary keys.
            allowed = {"categoryId", "allergenIds", "cutoff", "beforeRate", "afterRate",
                       "idempotencyKey", "expected_version", "record_id", "kind",
                       "query", "offset", "limit", "categoryScope", "category_id",
                       "dosage", "size", "memberKey"}
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            fields = [{"field": item["field"] if item["field"] in locations else "body",
                       "code": item["code"]} for item in fields]
        if request.url.path.startswith(("/api/v1/admin/communication", "/api/v1/admin/email-templates",
                                        "/api/v1/admin/products", "/api/v1/admin/opening-stock", "/api/v1/admin/kits-orders", "/api/v1/admin/spt-orders", "/api/v1/admin/lupin-orders",
                                        "/api/v1/admin/purchase-received/batch-settings",
                                        "/api/v1/admin/purchase-received/batch-allocations")):
            # Unknown property names can themselves contain a credential.
            fields = [{"field": "body", "code": "invalid_configuration"}]
        if request.url.path.startswith("/api/v1/admin/sales-targets"):
            from app.schemas.sales_targets import SalesTargetFields
            allowed = set(SalesTargetFields.model_fields) | {
                "expected_version", "target_id", "query", "limit", "offset", "format",
                "filename", "digest", "confirm", "zoneId", "zoneQuery", "zoneOffset",
            }
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            fields = [{"field": item["field"] if item["field"] in locations else "body",
                       "code": item["code"]} for item in fields]
        if request.url.path.startswith("/api/v1/admin/allergens"):
            from app.schemas.allergens import AllergenFields
            allowed = set(AllergenFields.model_fields) | {
                "expected_version", "allergen_id", "kind", "query", "limit", "offset",
                "format", "filename", "digest", "confirm", "include_unusable", "min_price", "max_price",
            }
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            fields = [{"field": item["field"] if item["field"] in locations else "body", "code": item["code"]} for item in fields]
        if request.url.path.startswith(("/api/v1/admin/staff", "/api/v1/admin/roles")):
            allowed = {"name", "email", "phone", "dialCountry", "role", "designation", "dateOfJoining", "status", "expected_version", "staff_id", "limit", "offset", "query", "cursor"}
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            if request.url.path.startswith("/api/v1/admin/roles"):
                locations = {f"{scope}.{name}" for scope in ("body", "query", "path")
                             for name in ("name", "description", "expected_version", "role_id", "limit", "cursor")}
            fields = [{"field": field["field"] if field["field"] in locations else "body",
                       "code": field["code"]} for field in fields]
        if request.url.path.startswith(("/api/v1/admin/zones", "/api/v1/admin/courier-partners", "/api/v1/admin/storage-locations", "/api/v1/admin/designations", "/api/v1/admin/headquarters", "/api/v1/admin/product-categories", "/api/v1/admin/vendors", "/api/v1/admin/opening-balances")):
            allowed = {"name", "address", "status", "expected_version", "query", "limit", "offset", "format", "filename", "digest", "confirm", "zone_id", "courier_id", "location_id"}
            allowed |= {"shortName", "designation_id"}
            allowed |= {"state_code", "headquarter_id"}
            allowed |= {"description", "unit_price", "min_price", "max_price", "product_category_id"}
            allowed |= {
                "vendorName", "gstNo", "registeredAddress",
                "pincode", "country", "state", "city", "addressLine1", "addressLine2",
                "contactPersonName", "emailId", "phoneNo", "dialCountry", "vendor_id",
                "pin", "action",
            }
            allowed |= {"startYear", "endYear", "doctorId", "amount", "balance_id"}
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            fields = [{"field": item["field"] if item["field"] in locations else "body",
                       "code": item["code"]} for item in fields]
        if request.url.path.startswith("/api/v1/admin/languages"):
            allowed = {"name", "expected_version", "query", "limit", "offset", "language_id",
                       "format", "filename", "digest", "confirm"}
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            fields = [{"field": item["field"] if item["field"] in locations else "body",
                       "code": item["code"]} for item in fields]
        if request.url.path.startswith("/api/v1/admin/mrs"):
            from app.schemas.mrs import MRFields
            allowed = set(MRFields.model_fields) | {"expected_version", "initialPassword", "mr_id", "pin",
                         "query", "limit", "offset", "format", "filename", "digest", "confirm", "kind",
                         "include_saved", "zone_id", "hq_id"}
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            fields = [{"field": item["field"] if item["field"] in locations else "body", "code": item["code"]}
                      for item in fields]
        if request.url.path.startswith("/api/v1/admin/doctors"):
            from app.schemas.doctors import DoctorFields
            allowed = set(DoctorFields.model_fields) | {"expected_version", "doctor_id", "selected", "id", "operation",
                         "verification", "query", "limit", "offset", "format", "filename", "digest", "confirm",
                         "include_saved", "zone_id", "mr_id"}
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            fields = [{"field": item["field"] if item["field"] in locations else "body", "code": item["code"]}
                      for item in fields]
        if request.url.path.startswith("/api/v1/admin/patients"):
            from app.schemas.patients import PatientFields
            allowed = set(PatientFields.model_fields) | {"expected_version", "patient_id", "query", "status",
                         "limit", "offset", "format", "filename", "digest", "confirm", "include_saved", "zone_id", "mr_id"}
            locations = {f"{scope}.{name}" for scope in ("body", "query", "path") for name in allowed}
            fields = [{"field": item["field"] if item["field"] in locations else "body", "code": item["code"]} for item in fields]
        from app.schemas.master_validation import master_field_errors
        master_fields = master_field_errors(request.url.path, exc.errors())
        if master_fields is not None:
            fields = master_fields
        if request.url.path.startswith("/api/v1/admin/immunotherapy-orders"):
            from app.schemas.immunotherapy_validation import order_field_errors
            fields = order_field_errors(exc.errors())
        return JSONResponse(error_body(request, 422, "Invalid request", fields=fields), status_code=422)

    @app.exception_handler(FileError)
    async def file_error(request: Request, exc: FileError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(StaffError)
    async def staff_error(request: Request, exc: StaffError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(CommunicationError)
    async def communication_error(request: Request, exc: CommunicationError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(ZoneError)
    async def zone_error(request: Request, exc: ZoneError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(LanguageError)
    async def language_error(request: Request, exc: LanguageError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(CourierError)
    async def courier_error(request: Request, exc: CourierError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(RoleError)
    async def role_error(request: Request, exc: RoleError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(LocationError)
    async def location_error(request: Request, exc: LocationError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(DesignationError)
    async def designation_error(request: Request, exc: DesignationError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(VendorError)
    async def vendor_error(request: Request, exc: VendorError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(SalesTargetError)
    async def sales_target_error(request: Request, exc: SalesTargetError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(HeadquarterError)
    async def headquarter_error(request: Request, exc: HeadquarterError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(ProductCategoryError)
    async def product_category_error(request: Request, exc: ProductCategoryError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(OpeningBalanceError)
    async def opening_balance_error(request: Request, exc: OpeningBalanceError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(AllergenError)
    async def allergen_error(request: Request, exc: AllergenError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(HsnError)
    async def hsn_error(request: Request, exc: HsnError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(PricingRuleError)
    async def pricing_rule_error(request: Request, exc: PricingRuleError):
        headers = {"X-IT-Tariff-Outcome": "rejected"} if getattr(exc, "tariff_terminal", False) else None
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status, headers=headers)

    @app.exception_handler(PRError)
    async def purchase_received_error(request: Request, exc: PRError):
        return JSONResponse(status_code=exc.status, content={"error": {"code": exc.code, "message": exc.message}})

    @app.exception_handler(ImmError)
    @app.exception_handler(POError)
    async def purchase_order_error(request: Request, exc: POError):
        headers = {"X-Immunotherapy-Outcome": "rejected"} if isinstance(exc, ImmError) and getattr(exc, "terminal", False) else None
        if isinstance(exc, ImmError) and getattr(exc, "settlement_terminal", False):
            headers = {"X-Settlement-Outcome": "rejected"}
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status, headers=headers)

    @app.exception_handler(MRError)
    async def mr_error(request: Request, exc: MRError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code), status_code=exc.status)

    @app.exception_handler(DirectoryCryptoError)
    async def directory_crypto_error(request: Request, exc: DirectoryCryptoError):
        return JSONResponse(error_body(request, exc.status, exc.message, exc.code),
                            status_code=exc.status, headers={"Cache-Control": "no-store"})

    @app.exception_handler(AuthError)
    async def revoked_identity(request: Request, exc: AuthError):
        return JSONResponse(error_body(request, 401, "Authentication required"), status_code=401,
                            headers={"WWW-Authenticate": "Bearer"})

    @app.exception_handler(RequestTooLarge)
    async def too_large(request: Request, exc: RequestTooLarge):
        return JSONResponse(error_body(request, 413, "Request too large"), status_code=413)

    app.include_router(system_router, prefix="/api/v1")
    if development_gate is not None:
        @app.get("/api/v1/development/compatibility", include_in_schema=False)
        async def development_compatibility():
            ready = await development_gate.ready()
            return JSONResponse({"format": 1, "identity": LOADED_IDENTITY, "ready": ready},
                                status_code=200 if ready else 503,
                                headers={"Cache-Control": "no-store"})
    app.include_router(auth_router, prefix="/api/v1")
    app.include_router(domain_router, prefix="/api/v1")
    app.include_router(files_router, prefix="/api/v1")
    app.include_router(reporting_router, prefix="/api/v1")
    app.include_router(staff_router, prefix="/api/v1")
    app.include_router(zones_router, prefix="/api/v1")
    app.include_router(languages_router, prefix="/api/v1")
    from app.api.v1.stellergo import router as stellergo_router
    app.include_router(stellergo_router, prefix="/api/v1")
    app.include_router(couriers_router, prefix="/api/v1")
    app.include_router(locations_router, prefix="/api/v1")
    app.include_router(designations_router, prefix="/api/v1")
    app.include_router(vendors_router, prefix="/api/v1")
    app.include_router(sales_targets_router, prefix="/api/v1")
    app.include_router(headquarters_router, prefix="/api/v1")
    app.include_router(mrs_router, prefix="/api/v1")
    app.include_router(doctors_router, prefix="/api/v1")
    app.include_router(patients_router, prefix="/api/v1")
    app.include_router(history_references_router, prefix="/api/v1")
    app.include_router(doctor_patients_router, prefix="/api/v1")
    app.include_router(follow_ups_router, prefix="/api/v1")
    app.include_router(my_day_router, prefix="/api/v1")
    app.include_router(doctor_dashboard_router, prefix="/api/v1")
    app.include_router(spotlight_router, prefix="/api/v1")
    app.include_router(episodes_router, prefix="/api/v1")
    app.include_router(patient360_router, prefix="/api/v1")
    app.include_router(symptoms_router, prefix="/api/v1")
    app.include_router(spotlight_consent_router, prefix="/api/v1")
    app.include_router(doctor_profile_router, prefix="/api/v1")
    app.include_router(best_practices_admin_router, prefix="/api/v1")
    app.include_router(best_practices_doctor_router, prefix="/api/v1")
    app.include_router(allergy_schedules_router, prefix="/api/v1")
    app.include_router(product_categories_router, prefix="/api/v1")
    app.include_router(opening_balances_router, prefix="/api/v1")
    app.include_router(allergens_router, prefix="/api/v1")
    app.include_router(hsn_router, prefix="/api/v1")
    app.include_router(pricing_rules_router, prefix="/api/v1")
    app.include_router(purchase_orders_router, prefix="/api/v1")
    app.include_router(immunotherapy_router, prefix="/api/v1")
    app.include_router(immunotherapy_extract_router, prefix="/api/v1")
    app.include_router(gst_settings_router, prefix="/api/v1")
    app.include_router(invoice_settings_router, prefix="/api/v1")
    app.include_router(low_stock_settings_router, prefix="/api/v1")
    app.include_router(kits_router, prefix="/api/v1")
    app.include_router(spt_router, prefix="/api/v1")
    app.include_router(lupin_router, prefix="/api/v1")
    app.include_router(shipments_router, prefix="/api/v1")
    app.include_router(upcoming_dosage_router, prefix="/api/v1")
    app.include_router(booster_conversion_router, prefix="/api/v1")
    app.include_router(mr_booster_router, prefix="/api/v1")
    app.include_router(order_cancellation_router, prefix="/api/v1")
    app.include_router(purchase_received_router, prefix="/api/v1")
    app.include_router(inventory_router, prefix="/api/v1")
    app.include_router(products_router, prefix="/api/v1")
    app.include_router(opening_stock_router, prefix="/api/v1")
    app.include_router(in_house_stock_router, prefix="/api/v1")
    app.include_router(settlements_router, prefix="/api/v1")
    app.include_router(order_details_report_router, prefix="/api/v1")
    app.include_router(mr_report_router, prefix="/api/v1")
    app.include_router(sales_target_report_router, prefix="/api/v1")
    app.include_router(mr_mini_dashboard_router, prefix="/api/v1")
    app.include_router(transaction_report_router, prefix="/api/v1")
    app.include_router(doctors_report_router, prefix="/api/v1")
    app.include_router(doctor_ledger_router, prefix="/api/v1")
    app.include_router(mr_ledger_router, prefix="/api/v1")
    app.include_router(profit_loss_report_router, prefix="/api/v1")
    app.include_router(inventory_reports_router, prefix="/api/v1")
    app.include_router(outstanding_payments_router, prefix="/api/v1")
    app.include_router(mr_discount_report_router, prefix="/api/v1")
    app.include_router(gst_report_router, prefix="/api/v1")
    app.include_router(kit_report_router, prefix="/api/v1")
    app.include_router(territory_sales_report_router, prefix="/api/v1")
    app.include_router(allergen_demand_report_router, prefix="/api/v1")
    app.include_router(mr_sales_router, prefix="/api/v1")
    app.include_router(admin_dashboard_router, prefix="/api/v1")
    app.include_router(order_notifications_router, prefix="/api/v1")
    app.include_router(order_drafts_router, prefix="/api/v1")
    app.include_router(talk_to_data_router, prefix="/api/v1")
    app.include_router(roles_router, prefix="/api/v1")
    app.include_router(role_urls_router, prefix="/api/v1")
    app.include_router(communication_router, prefix="/api/v1")
    app.include_router(email_templates_router, prefix="/api/v1")
    app.add_api_route("/api/healthz", lambda: {"status": "ok"}, methods=["GET"],
                      response_model=HealthStatus, operation_id="getHealthCheck", tags=["health"])
    original_openapi = app.openapi
    def openapi():
        spec = original_openapi()
        for path, item in spec["paths"].items():
            for method, operation_spec in item.items():
                if method not in ("get", "post", "delete"):
                    continue
                for response_spec in operation_spec["responses"].values():
                    headers = response_spec.setdefault("headers", {})
                    headers["X-Request-ID"] = {"schema": {"type": "string", "format": "uuid"},
                                               "description": "Server-generated request correlation ID"}
                    if method == "post" and (path == "/api/v1/files" or path.endswith("/replacement")):
                        headers["X-File-ID"] = {
                            "schema": {"type": "string", "format": "uuid"},
                            "description": "Present after a file reservation; use for metadata/recovery after a failure",
                        }
        return spec
    app.openapi = openapi
    from app.core.host_policy import HostPolicy
    app.add_middleware(HostPolicy, settings=settings)
    return app


app = create_app()
