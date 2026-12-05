"""Directory-key envelope, isolated AAD; historical inventories are untouched."""
import base64
import json
import secrets
import uuid
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from app.services.directory_inventory import DirectoryCryptoError


def aad(identity):
    return f"evexia:doctor-spotlight:v1:testimonial:{uuid.UUID(str(identity))}:payload".encode()


def seal(keys, identity, payload):
    nonce = secrets.token_bytes(12)
    data = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    encrypted = AESGCM(keys.keys[keys.active]).encrypt(nonce, data, aad(identity))
    return f"v1:{keys.active}:{base64.b64encode(nonce + encrypted).decode()}"


def unseal(keys, identity, ciphertext):
    try:
        version, key, raw = ciphertext.split(":")
        if version != "v1":
            raise ValueError()
        data = base64.b64decode(raw, validate=True)
        return json.loads(AESGCM(keys.keys[key]).decrypt(data[:12], data[12:], aad(identity)))
    except Exception:
        raise DirectoryCryptoError() from None
