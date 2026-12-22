"""Count actual ASGI bytes, retaining the existing 1 MiB JSON boundary."""
import re
from starlette.exceptions import HTTPException


class RequestTooLarge(HTTPException):
    def __init__(self):
        super().__init__(413, "Request too large")


def body_limit(method, path, max_upload_bytes):
    if method == "POST":
        if path in ("/api/v1/spotlight-consent/review", "/api/v1/spotlight-consent/image",
                    "/api/v1/spotlight-consent/decisions",
                    "/api/v1/doctor/testimonials/consent-review",
                    "/api/v1/doctor/testimonials/consent-requests"):
            return 16 * 1024
        if re.fullmatch(r"/api/v1/allergy-tests/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/reports", path):
            return min(max_upload_bytes, 10 * 1024 * 1024)
        if re.fullmatch(r"/api/v1/doctor/testimonials/patients/[0-9a-fA-F-]{36}/images", path):
            return min(max_upload_bytes, 5 * 1024 * 1024)
        if re.fullmatch(r"/api/v1/doctor/episodes/patients/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/images", path):
            return min(max_upload_bytes, 5 * 1024 * 1024)
        if path == "/api/v1/admin/best-practices/uploads":
            return min(max_upload_bytes, 100 * 1024 * 1024)
        if path == "/api/v1/doctor/episodes":
            return 32 * 1024
        if (re.fullmatch(r"/api/v1/admin/stellergo/allergens/[0-9a-f-]{36}/photos", path)
                or re.fullmatch(r"/api/v1/admin/stellergo/[0-9a-f-]{36}/versions/[1-9][0-9]{0,9}/pdf", path)):
            return min(max_upload_bytes, 10 * 1024 * 1024)
        if path.startswith("/api/v1/admin/immunotherapy-orders/prescriptions/") or path == "/api/v1/admin/kits-orders/attachments":
            return min(max_upload_bytes, 10 * 1024 * 1024) + 64 * 1024
        if path in ("/api/v1/admin/courier-partners/import/review", "/api/v1/admin/courier-partners/import/commit",
                    "/api/v1/admin/languages/import/review", "/api/v1/admin/languages/import/commit",
                    "/api/v1/admin/storage-locations/import/review", "/api/v1/admin/storage-locations/import/commit",
                    "/api/v1/admin/designations/import/review", "/api/v1/admin/designations/import/commit",
                    "/api/v1/admin/headquarters/import/review", "/api/v1/admin/headquarters/import/commit",
                    "/api/v1/admin/product-categories/import/review", "/api/v1/admin/product-categories/import/commit",
                    "/api/v1/admin/allergens/import/review", "/api/v1/admin/allergens/import/commit",
                    "/api/v1/admin/vendors/import/review", "/api/v1/admin/vendors/import/commit",
                    "/api/v1/admin/opening-balances/import/review", "/api/v1/admin/opening-balances/import/commit",
                    "/api/v1/admin/opening-stock/import/review",
                    "/api/v1/admin/mrs/import/review", "/api/v1/admin/mrs/import/commit"):
            return 2 * 1024 * 1024 + 64 * 1024
        if path in ("/api/v1/admin/zones/import/review", "/api/v1/admin/zones/import/commit",
                    "/api/v1/admin/stellergo/allergens/import/review",
                    "/api/v1/admin/stellergo/allergens/import/commit"):
            return 2 * 1024 * 1024
        if path == "/api/v1/files" or (path.startswith("/api/v1/files/") and path.endswith("/replacement")):
            return max_upload_bytes
    return 1_048_576


class RequestSizeLimit:
    def __init__(self, app, max_upload_bytes):
        self.app, self.max_upload_bytes = app, max_upload_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]
        is_upload = scope["method"] == "POST" and (
            path == "/api/v1/files" or
            (path.startswith("/api/v1/files/") and path.endswith("/replacement")) or
            path == "/api/v1/admin/best-practices/uploads"
        )
        limit = body_limit(scope["method"], path, self.max_upload_bytes)
        total = 0
        async def bounded_receive():
            nonlocal total
            message = await receive()
            if message["type"] == "http.request":
                total += len(message.get("body", b""))
                if total > limit:
                    raise RequestTooLarge()
            return message
        return await self.app(scope, bounded_receive, send)
