from collections.abc import Callable
import re

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db import read_snapshot
from app.db.session import get_db
from app.repositories.sessions import event
from app.services.auth import AccessExpired, AuthError, Identity, SessionReplaced, identity_from_token
from app.services.zone_policy import zone_allowed
from app.services.master_policy import master_allowed

bearer = HTTPBearer(auto_error=False)

# Permission names are the policy surface; role names are only principals mapped
# into permissions. File-specific object checks belong to the file service.
PERMISSION_ROLES = {
    "admin.access": frozenset({"super_admin"}),
    "staff.manage": frozenset({"super_admin"}),
    "roles.manage": frozenset({"super_admin"}),
    "domain.provision": frozenset({"super_admin"}),
    "domain.assign_patient": frozenset({"super_admin"}),
}


def _doctor_episode_request_allowed(method: str, path: str) -> bool:
    prefix = "/api/v1/doctor/episodes"
    identity = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
    if method == "GET":
        return bool(path in {prefix, f"{prefix}/patients", f"{prefix}/symptoms"}
                    or re.fullmatch(rf"{prefix}/patients/{identity}(?:/it-suborders)?", path)
                    or re.fullmatch(rf"{prefix}/requests/{identity}", path)
                    or re.fullmatch(rf"{prefix}/{identity}/images/{identity}", path))
    return bool(method == "POST" and (path == prefix
                or re.fullmatch(rf"{prefix}/patients/{identity}/images", path)))


def _doctor_spotlight_request_allowed(method: str, path: str) -> bool:
    """Admit only the existing private Spotlight operations, not a prefix grant."""
    prefix = "/api/v1/doctor/testimonials"
    identity = (
        r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
        r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
    )
    if method == "GET":
        return (
            path in {prefix, f"{prefix}/patients", f"{prefix}/categories", f"{prefix}/download-logs"}
            or re.fullmatch(rf"{prefix}/{identity}/edits/{identity}", path) is not None
            or re.fullmatch(rf"{prefix}/(?:requests/)?{identity}", path) is not None
            or re.fullmatch(rf"{prefix}/{identity}/images/{identity}", path) is not None
            or re.fullmatch(rf"{prefix}/{identity}/(?:presentation|consent-history)", path) is not None
        )
    if method == "POST":
        return (
            path == prefix
            or path in {f"{prefix}/consent-review", f"{prefix}/consent-requests", f"{prefix}/report-downloads"}
            or re.fullmatch(rf"{prefix}/{identity}/(?:presentation|edits|downloads)", path) is not None
            or re.fullmatch(rf"{prefix}/patients/{identity}/images", path) is not None
        )
    return False


def _doctor_followup_and_patient_action_allowed(method: str, path: str) -> bool:
    identity = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
    if method == "GET":
        return bool(
            path in {"/api/v1/doctor/follow-ups", "/api/v1/doctor/my-day",
                     "/api/v1/doctor/dashboard", "/api/v1/doctor/dashboard/details"}
            or re.fullmatch(rf"/api/v1/doctor/patients/{identity}", path)
            or re.fullmatch(rf"/api/v1/doctor/my-day/patients/{identity}", path)
        )
    if method == "POST":
        return bool(
            path == "/api/v1/doctor/follow-ups"
            or re.fullmatch(rf"/api/v1/doctor/patients/{identity}/status", path)
            or re.fullmatch(rf"/api/v1/doctor/my-day/patients/{identity}(?:/not-responding)?", path)
        )
    if method == "PATCH":
        return bool(re.fullmatch(rf"/api/v1/doctor/follow-ups/{identity}/status", path))
    return False


def _doctor_best_practice_request_allowed(method: str, path: str) -> bool:
    prefix = "/api/v1/doctor/best-practices"
    identity = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
    return bool(
        method == "POST" and (
            re.fullmatch(rf"{prefix}/{identity}/open", path)
            or re.fullmatch(rf"{prefix}/{identity}/complete", path)
        )
        or method == "GET" and re.fullmatch(rf"{prefix}/{identity}/(?:file|thumbnail)", path)
    )


def _doctor_allergy_results_allowed(method: str, path: str) -> bool:
    identity = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
    prefix = rf"/api/v1/allergy-tests/{identity}"
    return bool(
        method == "GET" and (re.fullmatch(prefix, path)
                            or re.fullmatch(rf"{prefix}/templates", path)
                            or re.fullmatch(rf"{prefix}/templates/{identity}/versions/[1-9][0-9]{{0,9}}", path)
                            or re.fullmatch(rf"{prefix}/reports/{identity}/source", path))
        or method == "POST" and (re.fullmatch(rf"{prefix}/(?:conducted|results|review|reports)", path)
                                or re.fullmatch(rf"{prefix}/reports/{identity}/reconcile", path))
    )


def current_identity(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Identity:
    if not credentials or credentials.scheme.lower() != "bearer":
        event(db, "authentication_rejection", "failure", db.info.get("request_id"), reason="missing_bearer")
        db.commit()
        raise HTTPException(status_code=401, detail="Authentication required", headers={"WWW-Authenticate": "Bearer"})
    try:
        identity = identity_from_token(db, credentials.credentials, settings)
        # Admit only approved Doctor-self, Patient, scheduling and Spotlight routes.
        # Dedicated services still revalidate the saved Doctor and ownership;
        # this does not grant Admin directories or MR-only confirmation.
        if identity.role == "doctor" and (request.method, request.url.path) not in {
            ("GET", "/api/v1/auth/me"), ("GET", "/api/v1/auth/session"),
            ("POST", "/api/v1/admin/reporting/activity"),
            ("GET", "/api/v1/doctor/patients"),
            ("GET", "/api/v1/doctor/profile"),
            ("GET", "/api/v1/doctor/best-practices"),
            ("POST", "/api/v1/doctor/patients"),
            ("GET", "/api/v1/doctor/patients/language-choices"),
            ("GET", "/api/v1/allergy-tests"),
            ("POST", "/api/v1/allergy-tests"),
            ("GET", "/api/v1/allergy-tests/options"),
        } and not (
            request.method == "GET"
            and (
                re.fullmatch(r"/api/v1/doctor/patients/postal/[1-9][0-9]{5}", request.url.path)
                or re.fullmatch(
                    r"/api/v1/patient-360/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
                    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/(?:identity|results|episodes|orders|reports)",
                    request.url.path,
                )
                or re.fullmatch(
                    r"/api/v1/patient-360/[0-9a-fA-F-]{36}/reports/[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/source",
                    request.url.path,
                )
                or re.fullmatch(
                    r"/api/v1/allergy-tests/requests/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-"
                    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
                    request.url.path,
                )
            )
        ) and not _doctor_spotlight_request_allowed(request.method, request.url.path) and not _doctor_allergy_results_allowed(request.method, request.url.path) and not _doctor_episode_request_allowed(request.method, request.url.path) and not _doctor_followup_and_patient_action_allowed(request.method, request.url.path) and not _doctor_best_practice_request_allowed(request.method, request.url.path):
            raise HTTPException(403, "Doctor access is limited to the authenticated Doctor workspace.")
        if read_snapshot.uses_snapshot(request.method, request.url.path):
            read_snapshot.begin(db)
        return identity
    except AuthError as exc:
        headers = {"WWW-Authenticate": "Bearer", "Cache-Control": "no-store"}
        if isinstance(exc, SessionReplaced):
            headers["X-Session-Reason"] = "replaced"
        else:
            headers["X-Session-Reason"] = "expired" if isinstance(exc, AccessExpired) else "invalid"
        raise HTTPException(status_code=401, detail="Authentication required", headers=headers) from None


def require_roles(*roles: str) -> Callable:
    def check(identity: Identity = Depends(current_identity)) -> Identity:
        if identity.role not in roles:
            raise HTTPException(status_code=403, detail="Access denied")
        return identity
    return check


def require_permissions(*permissions: str) -> Callable:
    allowed_roles = set.intersection(
        *(set(PERMISSION_ROLES.get(permission, ())) for permission in permissions)
    ) if permissions else set()

    def check(identity: Identity = Depends(current_identity)) -> Identity:
        if not permissions or any(permission not in PERMISSION_ROLES for permission in permissions):
            raise HTTPException(status_code=403, detail="Access denied")
        if identity.role not in allowed_roles or any(
            permission not in identity.permissions for permission in permissions
        ):
            raise HTTPException(status_code=403, detail="Access denied")
        return identity

    return check


def require_cookie_origin(request: Request, settings: Settings = Depends(get_settings)) -> None:
    origin = request.headers.get("origin")
    own_origin = str(request.base_url).rstrip("/")
    if not origin or origin.rstrip("/") not in (own_origin, *settings.allowed_origins):
        raise HTTPException(status_code=403, detail="Origin not allowed")


def require_zone(action=None, protected=False) -> Callable:
    """Early refusal before uploads/parsers; services repeat this under locks."""
    def check(identity: Identity = Depends(current_identity)) -> Identity:
        if not zone_allowed(identity, action, protected):
            raise HTTPException(status_code=403, detail="Zone access denied")
        return identity
    return check


def require_master(resource, action=None, protected=False) -> Callable:
    def check(identity: Identity = Depends(current_identity)) -> Identity:
        if not master_allowed(identity, resource, action, protected):
            raise HTTPException(status_code=403, detail="Master access denied")
        return identity
    return check


def require_capability(resource, action=None) -> Callable:
    """Early rejection; every service must repeat under the shared policy lock."""
    from app.services.capability_policy import allowed, readable
    def check(identity: Identity = Depends(current_identity)) -> Identity:
        if not (readable(identity, resource) if action is None else allowed(identity, resource, action)):
            raise HTTPException(403, "Access denied")
        return identity
    return check


def require_role_read(identity: Identity = Depends(current_identity)) -> Identity:
    from app.services.capability_policy import readable, allowed
    if not (readable(identity, "role") or allowed(identity, "permissions", "view")):
        raise HTTPException(403, "Access denied")
    return identity


def operation_router(resource, operations, *, allow_mr=False, protected_operations=(), other_operations=None) -> Callable:
    """An explicit endpoint catalogue; unlisted siblings remain protected."""
    from app.services.capability_policy import allowed, readable, is_super_admin
    def check(request: Request, identity: Identity = Depends(current_identity)) -> Identity:
        name = request.scope["endpoint"].__name__
        # Explicit protected decisions precede even the MR service delegation.
        if name in protected_operations:
            if not is_super_admin(identity):
                raise HTTPException(403, "Access denied")
            return identity
        if name in (other_operations or {}):
            if not any(readable(identity, target) if action is None else allowed(identity, target, action)
                       for target, action in other_operations[name]):
                raise HTTPException(403, "Access denied")
            return identity
        # This only admits an MR to the existing workflow-specific service;
        # the service still enforces saved MR ownership/relationships.
        if allow_mr and identity.role == "mr" and identity.mr is not None:
            return identity
        if name not in operations:
            if not is_super_admin(identity):
                raise HTTPException(403, "Access denied")
        else:
            action = operations[name]
            if not (readable(identity, resource) if action is None else allowed(identity, resource, action)):
                raise HTTPException(403, "Access denied")
        return identity
    return check


def master_router(resource) -> Callable:
    """Early action gate using explicit existing endpoint names, never HTTP verbs."""
    operations = {"listing": None, "detail": None, "filters": None,
                  "create": "add", "edit": "edit", "status": "edit", "contact": "edit",
                  "delete": "delete", "bulk": "edit", "export": "export",
                  "sample": "import", "review": "import", "commit": "import",
                  "username": "add", "references": None, "choices": None, "territory_references": None,
                  "waiting_symptoms": None, "approve_symptom": "add", "decline_symptom": "edit"}
    def check(request: Request, identity: Identity = Depends(current_identity)) -> Identity:
        name = request.scope["endpoint"].__name__
        # Protected sibling operations (e.g. Language history) remain singleton-only.
        if name not in operations and master_allowed(identity, resource, protected=True):
            return identity
        if name not in operations or not master_allowed(identity, resource, operations[name]):
            raise HTTPException(403, "Master access denied")
        return identity
    return check


def workspace_router(operations, *, mr_operations=()) -> Callable:
    """Explicit multi-resource early gate; domain writers repeat fresh grants.

    Each named endpoint owns one or more (resource, action) alternatives. An
    omitted endpoint stays protected, including newly added sibling routes.
    """
    from app.services.capability_policy import allowed, readable, is_super_admin
    def check(request: Request, identity: Identity = Depends(current_identity)) -> Identity:
        name = request.scope["endpoint"].__name__
        if identity.role == "mr" and identity.mr is not None and name in mr_operations:
            return identity
        alternatives = operations.get(name, ())
        if not any(readable(identity, resource) if action is None else allowed(identity, resource, action)
                   for resource, action in alternatives):
            if not is_super_admin(identity):
                raise HTTPException(403, "Access denied")
        return identity
    return check
