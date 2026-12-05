"""No database, configured accounts, cookie operations or settings discovery."""
import unittest
import uuid
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch

import jwt
from fastapi import HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials

from app.api.deps import current_identity
from app.core.security import utcnow
from app.services import auth


class AccessRecoveryReasons(unittest.TestCase):
    def setUp(self):
        self.settings = SimpleNamespace(
            signing_key="synthetic-access-recovery-signature-key-only",
            jwt_issuer="synthetic-issuer", jwt_audience="synthetic-audience")
        self.user_id = uuid.uuid4()
        self.user = SimpleNamespace(id=self.user_id, is_active=True,
                                    token_version=1, identity_version=1)
        self.events = []
        self.db = SimpleNamespace(info={}, get=lambda *_: self.user, commit=lambda: None)
        self.event_patch = patch.object(auth.repository, "event",
                                       side_effect=lambda *args, **kw: self.events.append(args[-1]))
        self.event_patch.start()
        self.addCleanup(self.event_patch.stop)

    def token(self, *, expired=False, key=None):
        now = utcnow()
        return jwt.encode({
            "sub": str(self.user_id), "ver": 1, "identity_version": 1,
            "typ": "access", "jti": str(uuid.uuid4()), "sid": "a" * 48,
            "iat": now - timedelta(minutes=20),
            "exp": now + timedelta(minutes=-10 if expired else 10),
            "iss": self.settings.jwt_issuer, "aud": self.settings.jwt_audience,
        }, key or self.settings.signing_key, algorithm="HS256")

    def reason(self, token):
        request = Request({"type": "http", "method": "GET", "path": "/api/v1/auth/me",
                           "headers": [], "state": {}})
        with self.assertRaises(HTTPException) as failure:
            current_identity(request, HTTPAuthorizationCredentials(scheme="Bearer", credentials=token),
                             self.db, self.settings)
        self.assertEqual(failure.exception.status_code, 401)
        self.assertEqual(failure.exception.headers["Cache-Control"], "no-store")
        return failure.exception.headers["X-Session-Reason"]

    def test_expired_signed_access_is_distinct_and_remains_rejected(self):
        session = SimpleNamespace(user_id=self.user_id, status="ACTIVE",
                                  expires_at=utcnow() + timedelta(hours=1),
                                  token_version=1, identity_version=1)
        with patch.object(auth.repository, "get_session", return_value=session):
            self.assertEqual(self.reason(self.token(expired=True)), "expired")
        self.assertEqual(self.events[-1], "invalid_token")

    def test_expired_forged_access_is_invalid_not_renewable_evidence(self):
        self.assertEqual(self.reason(self.token(expired=True, key="other-synthetic-signature-key-only")),
                         "invalid")

    def test_revoked_access_session_is_invalid(self):
        session = SimpleNamespace(user_id=self.user_id, status="REVOKED")
        with patch.object(auth.repository, "get_session", return_value=session), \
                patch.object(auth, "_was_replaced", return_value=False):
            self.assertEqual(self.reason(self.token()), "invalid")

    def test_expired_access_cannot_hide_revocation_behind_a_newer_cookie(self):
        session = SimpleNamespace(user_id=self.user_id, status="REVOKED")
        with patch.object(auth.repository, "get_session", return_value=session), \
                patch.object(auth, "_was_replaced", return_value=False):
            self.assertEqual(self.reason(self.token(expired=True)), "invalid")

    def test_known_replacement_retains_its_distinct_terminal_reason(self):
        session = SimpleNamespace(user_id=self.user_id, status="REVOKED")
        with patch.object(auth.repository, "get_session", return_value=session), \
                patch.object(auth, "_was_replaced", return_value=True):
            self.assertEqual(self.reason(self.token()), "replaced")

    def test_changed_security_version_is_invalid(self):
        self.user.token_version = 2
        self.assertEqual(self.reason(self.token()), "invalid")


if __name__ == "__main__":
    unittest.main()
