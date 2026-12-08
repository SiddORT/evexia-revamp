"""Follow-up notes encryption using the managed directory keyring."""
import base64
import secrets
import uuid
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from app.services.directory_inventory import DirectoryCryptoError


def aad(identity):
    return f"evexia:doctor-follow-ups:v1:{uuid.UUID(str(identity))}:notes".encode()


def seal(keys, identity, notes: str) -> str:
    nonce = secrets.token_bytes(12)
    encrypted = AESGCM(keys.keys[keys.active]).encrypt(nonce, notes.encode("utf-8"), aad(identity))
    return f"v1:{keys.active}:{base64.b64encode(nonce + encrypted).decode()}"


def unseal(keys, identity, ciphertext: str | None) -> str:
    if not ciphertext:
        return ""
    try:
        version, key, raw = ciphertext.split(":")
        if version != "v1":
            raise ValueError()
        data = base64.b64decode(raw, validate=True)
        return AESGCM(keys.keys[key]).decrypt(data[:12], data[12:], aad(identity)).decode("utf-8")
    except Exception:
        raise DirectoryCryptoError() from None
