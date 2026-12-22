import hashlib
import io
import os
import socket
import struct
import zlib
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from PIL import Image
from pypdf import PdfWriter
from pypdf.generic import (
    DecodedStreamObject,
    DictionaryObject,
    NameObject,
    NumberObject,
)

from app.core.config import Settings
from app.services.file_policy import FileError
from app.services.files import require_verified_upload
from app.services.stellergo_pdf import _diagnostic_reason
from app.services.verification import ClamdScanner, validated_extension, verify


def make_settings(**overrides):
    values = {"database_url": "sqlite:///unused", "max_upload_bytes": 4096, **overrides}
    return Settings(**values)


def png_bytes(width=1, height=1):
    def chunk(kind, payload):
        return (
            struct.pack("!I", len(payload))
            + kind
            + payload
            + struct.pack("!I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
        )

    header = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    pixels = b"".join(b"\x00\x00\x00\x00\xff" for _ in range(height))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(pixels))
        + chunk(b"IEND", b"")
    )


def jpeg_bytes(width=1, height=1):
    image = Image.new("RGB", (width, height), color=(30, 60, 90))
    content = io.BytesIO()
    image.save(content, format="JPEG")
    return content.getvalue()


def pdf_bytes(page_count=1):
    writer = PdfWriter()
    for _ in range(page_count):
        writer.add_blank_page(width=100, height=100)
    content = io.BytesIO()
    writer.write(content)
    return content.getvalue()


class InjectedScanner:
    def __init__(self, result="clean"):
        self.result = result
        self.received = None

    def scan(self, content, settings):
        self.received = content
        return self.result


@pytest.mark.parametrize(
    ("filename", "content_type", "content", "extension"),
    [
        ("profile.png", "image/png", png_bytes(), "png"),
        ("profile.jpeg", "image/jpeg", jpeg_bytes(), "jpeg"),
        ("report.pdf", "application/pdf", pdf_bytes(), "pdf"),
    ],
)
def test_verify_checks_format_and_returns_real_byte_metadata(
    filename, content_type, content, extension
):
    result = verify(io.BytesIO(content), filename, content_type, make_settings())
    assert result.extension == extension
    assert result.content_type == content_type
    assert result.size == len(content)
    assert result.checksum == hashlib.sha256(content).hexdigest()
    assert result.scanner_status == "unavailable"


def test_verify_only_reports_clean_from_a_configured_or_injected_scanner():
    content = png_bytes()
    scanner = InjectedScanner()
    result = verify(
        io.BytesIO(content),
        "profile.png",
        "image/png",
        make_settings(scanner_backend="unavailable"),
        scanner=scanner,
    )
    assert scanner.received == content
    assert result.scanner_status == "clean"
    assert verify(
        io.BytesIO(content),
        "profile.png",
        "image/png",
        make_settings(scanner_backend="unavailable"),
    ).scanner_status == "unavailable"


def test_verified_extension_is_available_before_body_streaming_and_verify_is_retryable():
    assert validated_extension("Report.PDF") == "pdf"
    assert validated_extension("portrait.JPEG") == "jpeg"
    content = png_bytes()
    staged = io.BytesIO(content)
    result = verify(staged, "profile.png", "image/png", make_settings())
    assert result.extension == validated_extension("profile.png")
    assert staged.tell() == 0
    retried = verify(staged, "profile.png", "image/png", make_settings())
    assert retried.checksum == result.checksum
    assert staged.tell() == 0


@pytest.mark.parametrize("status", ["infected", "error", "unavailable"])
def test_verify_preserves_nonclean_scanner_states(status):
    result = verify(
        io.BytesIO(png_bytes()),
        "profile.png",
        "image/png",
        make_settings(),
        scanner=InjectedScanner(status),
    )
    assert result.scanner_status == status


class RaisingScanner:
    def scan(self, content, settings):
        raise TimeoutError("scanner timed out")


def test_verify_converts_scanner_exception_to_fail_closed_error():
    result = verify(
        io.BytesIO(png_bytes()),
        "profile.png",
        "image/png",
        make_settings(),
        scanner=RaisingScanner(),
    )
    assert result.scanner_status == "error"


@pytest.mark.parametrize(
    ("filename", "content_type", "content"),
    [
        ("../profile.png", "image/png", png_bytes()),
        ("profile%2epng", "image/png", png_bytes()),
        ("profile.jpg", "image/png", png_bytes()),
        ("profile.pdf", "application/pdf", b"\x89PNG\r\n\x1a\n"),
        ("profile.png", "image/png", b"\x89PNG\r\n\x1a\nnot a png"),
    ],
)
def test_verify_rejects_unsafe_filename_and_mime_signature_mismatches(
    filename, content_type, content
):
    with pytest.raises(ValueError):
        verify(io.BytesIO(content), filename, content_type, make_settings())


def test_real_image_and_pdf_parsers_reject_malformed_structures():
    image = jpeg_bytes()
    scan_start = image.index(b"\xff\xda")
    scan_length = int.from_bytes(image[scan_start + 2 : scan_start + 4], "big")
    scan_end = scan_start + 2 + scan_length
    missing_entropy = image[:scan_end] + b"\xff\xd9"
    with pytest.raises(ValueError, match="malformed"):
        verify(
            io.BytesIO(missing_entropy),
            "truncated.jpg",
            "image/jpeg",
            make_settings(),
        )

    fake_pdf = b"%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF\n"
    with pytest.raises(ValueError, match="malformed"):
        verify(io.BytesIO(fake_pdf), "fake.pdf", "application/pdf", make_settings())


def test_verify_bounds_actual_bytes_and_parser_expansion():
    settings = make_settings(max_upload_bytes=32)
    with pytest.raises(ValueError, match="size limit"):
        verify(io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"x" * 64), "a.png", "image/png", settings)

    oversized_dimensions = png_bytes(width=5000, height=5000)
    with pytest.raises(ValueError, match="dimensions"):
        verify(
            io.BytesIO(oversized_dimensions),
            "large.png",
            "image/png",
            make_settings(),
        )


def test_verify_rejects_malformed_or_active_pdf_and_excessive_pages():
    with pytest.raises(ValueError, match="malformed"):
        verify(io.BytesIO(b"%PDF-1.4\nnot finished"), "bad.pdf", "application/pdf", make_settings())
    active_pdf = pdf_bytes()
    active = active_pdf.replace(b"\n", b"\n% /JavaScript\n", 1)
    with pytest.raises(ValueError, match="active"):
        verify(io.BytesIO(active), "active.pdf", "application/pdf", make_settings())

    excessive = pdf_bytes(2001)
    with pytest.raises(ValueError, match="page-count"):
        verify(
            io.BytesIO(excessive),
            "many-pages.pdf",
            "application/pdf",
            make_settings(max_upload_bytes=4 * 1024 * 1024),
        )


def _pdf_with_image_stream(stream_payload: bytes) -> bytes:
    writer = PdfWriter()
    page = writer.add_blank_page(width=100, height=100)
    image_stream = DecodedStreamObject()
    image_stream.set_data(stream_payload)
    image_stream.update(
        {
            NameObject("/Type"): NameObject("/XObject"),
            NameObject("/Subtype"): NameObject("/Image"),
            NameObject("/Width"): NumberObject(1),
            NameObject("/Height"): NumberObject(1),
            NameObject("/ColorSpace"): NameObject("/DeviceRGB"),
            NameObject("/BitsPerComponent"): NumberObject(8),
            NameObject("/Filter"): NameObject("/DCTDecode"),
        }
    )
    image_ref = writer._add_object(image_stream)
    page[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/XObject"): DictionaryObject({NameObject("/Im0"): image_ref})}
    )
    content = io.BytesIO()
    writer.write(content)
    return content.getvalue()


def _pdf_with_compressed_active_object_stream() -> bytes:
    # Build a minimal valid PDF 1.5 with an /ObjStm (FlateDecode compressed)
    # containing an object with /OpenAction and /JS so raw-byte scanning cannot see them.
    objstm_body = b"4 0 << /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (alert(1)) >> >>"
    compressed = zlib.compress(objstm_body)
    parts = [b"%PDF-1.5\n"]
    offsets = {}

    def add_obj(num: int, body: bytes) -> None:
        offsets[num] = sum(len(p) for p in parts)
        parts.append(f"{num} 0 obj\n".encode("ascii") + body + b"\nendobj\n")

    add_obj(2, b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    add_obj(3, b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>")
    add_obj(
        5,
        f"<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length {len(compressed)} >>\nstream\n".encode(
            "ascii"
        )
        + compressed
        + b"\nendstream",
    )

    xref_offset = sum(len(p) for p in parts)
    # Cross-reference stream (object 6) with entries for objects 0..6
    # Entry format /W [1 2 1]: type (1B), field2 (2B), field3 (1B)
    xref_entries = b"".join(
        [
            struct.pack(">BHB", 0, 0, 255),  # 0: free
            struct.pack(">BHB", 0, 0, 0),  # 1: free
            struct.pack(">BHB", 1, offsets[2], 0),  # 2: normal
            struct.pack(">BHB", 1, offsets[3], 0),  # 3: normal
            struct.pack(">BHB", 2, 5, 0),  # 4: compressed in ObjStm 5, index 0
            struct.pack(">BHB", 1, offsets[5], 0),  # 5: ObjStm
            struct.pack(">BHB", 1, xref_offset, 0),  # 6: XRef stream itself
        ]
    )
    add_obj(
        6,
        f"<< /Type /XRef /Size 7 /W [1 2 1] /Root 4 0 R /Length {len(xref_entries)} >>\nstream\n".encode(
            "ascii"
        )
        + xref_entries
        + b"\nendstream",
    )
    parts.append(f"startxref\n{xref_offset}\n%%EOF\n".encode("ascii"))
    return b"".join(parts)


def test_verify_allows_active_like_bytes_in_image_stream_and_rejects_real_active_pdfs():
    jpeg_with_tokens = jpeg_bytes()[:-2] + b"\x00/JS /AA /JavaScript /OpenAction /Launch\x00" + b"\xff\xd9"
    safe_pdf = _pdf_with_image_stream(jpeg_with_tokens)
    assert b"/JS" in safe_pdf and b"/AA" in safe_pdf
    result = verify(
        io.BytesIO(safe_pdf),
        "stellergo.pdf",
        "application/pdf",
        make_settings(max_upload_bytes=1024 * 1024),
    )
    assert result.extension == "pdf"
    assert result.size == len(safe_pdf)

    # Real active PDF with compressed object stream (hidden from raw-byte regex) must be rejected.
    compressed_active = _pdf_with_compressed_active_object_stream()
    assert b"/OpenAction" not in compressed_active and b"/JS" not in compressed_active
    with pytest.raises(ValueError, match="active"):
        verify(
            io.BytesIO(compressed_active),
            "compressed-active.pdf",
            "application/pdf",
            make_settings(max_upload_bytes=1024 * 1024),
        )


def test_stellergo_pdf_diagnostic_reason_is_sanitized():
    assert (
        _diagnostic_reason(
            "verify",
            ValueError("PDF contains unsupported active or embedded content (parser_status=active_pdf, exit=0)"),
        )
        == "parser_active_pdf"
    )
    assert _diagnostic_reason("scanner", ValueError("Unverified PDF"), "unavailable") == "scanner_unavailable"
    assert (
        _diagnostic_reason("storage_put", OSError("/private/storage/secret/path/file.pdf permission denied"))
        == "storage_put_failed"
    )


def test_clamd_recognizes_typical_found_response(monkeypatch):
    class FakeClamdSocket:
        def __init__(self):
            self.timeouts = []
            self.sent = bytearray()

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def settimeout(self, timeout):
            self.timeouts.append(timeout)

        def sendall(self, data):
            self.sent.extend(data)

        def recv(self, size):
            return b"stream: Eicar-Test-Signature FOUND\x00"

    fake_socket = FakeClamdSocket()
    monkeypatch.setattr("app.services.verification.socket.create_connection", lambda *a, **k: fake_socket)
    settings = make_settings(scanner_backend="clamd", scanner_timeout_seconds=3)
    assert ClamdScanner().scan(b"EICAR", settings) == "infected"
    assert bytes(fake_socket.sent).startswith(b"zINSTREAM\0")
    assert max(fake_socket.timeouts) <= 3


def test_clamd_connection_drop_during_scan_is_an_error(monkeypatch):
    class ClosedClamdSocket:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def settimeout(self, timeout):
            pass

        def sendall(self, data):
            pass

        def recv(self, size):
            return b""

    monkeypatch.setattr(
        "app.services.verification.socket.create_connection",
        lambda *args, **kwargs: ClosedClamdSocket(),
    )
    settings = make_settings(scanner_backend="clamd")
    assert ClamdScanner().scan(png_bytes(), settings) == "error"


def test_clamd_ping_confirms_readiness_without_returning_server_details(monkeypatch):
    class FakeClamdSocket:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def settimeout(self, timeout):
            assert timeout <= 3

        def sendall(self, data):
            assert data == b"zPING\0"

        def recv(self, size):
            return b"PONG\0"

    monkeypatch.setattr(
        "app.services.verification.socket.create_connection",
        lambda *args, **kwargs: FakeClamdSocket(),
    )
    settings = make_settings(scanner_backend="clamd", scanner_timeout_seconds=3)
    assert ClamdScanner().ping(settings) is True


def test_clamd_ping_fails_closed_for_non_pong_or_unreachable_endpoint(monkeypatch):
    class FakeClamdSocket:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def settimeout(self, timeout):
            pass

        def sendall(self, data):
            pass

        def recv(self, size):
            return b"UNKNOWN COMMAND\0"

    monkeypatch.setattr(
        "app.services.verification.socket.create_connection",
        lambda *args, **kwargs: FakeClamdSocket(),
    )
    settings = make_settings(scanner_backend="clamd")
    assert ClamdScanner().ping(settings) is False

    def unreachable(*args, **kwargs):
        raise ConnectionRefusedError("private host and port are not exposed")

    monkeypatch.setattr("app.services.verification.socket.create_connection", unreachable)
    assert ClamdScanner().ping(settings) is False


def test_scanner_health_route_distinguishes_disabled_and_unreachable(monkeypatch):
    from app.api.v1 import system

    disabled = make_settings(scanner_backend="unavailable")
    with pytest.raises(HTTPException) as unavailable:
        system.scanner_readiness(disabled)
    assert unavailable.value.status_code == 503
    assert unavailable.value.detail == {
        "status": "unavailable",
        "backend": "unavailable",
    }

    configured = make_settings(scanner_backend="clamd")
    monkeypatch.setattr(system.ClamdScanner, "ping", lambda self, settings: False)
    with pytest.raises(HTTPException) as unreachable:
        system.scanner_readiness(configured)
    assert unreachable.value.status_code == 503
    assert unreachable.value.detail == {"status": "unreachable", "backend": "clamd"}

    monkeypatch.setattr(system.ClamdScanner, "ping", lambda self, settings: True)
    assert system.scanner_readiness(configured) == {
        "status": "ready",
        "backend": "clamd",
    }


@pytest.mark.skipif(
    not os.environ.get("TEST_CLAMD_HOST"),
    reason="set TEST_CLAMD_HOST/TEST_CLAMD_PORT to an isolated ClamAV test daemon",
)
def test_real_clamd_scans_clean_formats_and_rejects_eicar_signature():
    settings = make_settings(
        scanner_backend="clamd",
        clamd_host=os.environ["TEST_CLAMD_HOST"],
        clamd_port=int(os.environ.get("TEST_CLAMD_PORT", "3310")),
    )
    clean_files = [
        ("clean.png", "image/png", png_bytes()),
        ("clean.jpg", "image/jpeg", jpeg_bytes()),
        ("clean.pdf", "application/pdf", pdf_bytes()),
    ]
    for filename, media_type, content in clean_files:
        result = verify(io.BytesIO(content), filename, media_type, settings)
        assert result.scanner_status == "clean", filename

    eicar = (
        b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
    )
    assert ClamdScanner().scan(eicar, settings) == "infected"


def test_unreachable_clamd_scan_is_an_error():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        unused_port = listener.getsockname()[1]
    settings = make_settings(
        scanner_backend="clamd",
        clamd_host="127.0.0.1",
        clamd_port=unused_port,
    )
    result = verify(
        io.BytesIO(png_bytes()),
        "upload.png",
        "image/png",
        settings,
    )
    assert result.scanner_status == "error"


@pytest.mark.parametrize(
    ("scanner_status", "expected_code", "expected_status"),
    [
        ("unavailable", "scanner_unavailable", 503),
        ("error", "scanner_failed", 503),
        ("infected", "file_scan_rejected", 415),
    ],
)
def test_nonclean_scan_never_reports_an_upload_as_attached(
    scanner_status, expected_code, expected_status
):
    result = SimpleNamespace(state="quarantined", scanner_status=scanner_status)
    with pytest.raises(FileError) as error:
        require_verified_upload(result)
    assert error.value.code == expected_code
    assert error.value.status == expected_status
    assert "quarantined" in error.value.message or "not attached" in error.value.message


def test_settings_bound_storage_and_scanner_limits():
    with pytest.raises(ValueError):
        make_settings(download_grant_seconds=901)
    with pytest.raises(ValueError):
        make_settings(file_rate_limit=0)
    with pytest.raises(ValueError):
        make_settings(file_concurrency_limit=65)
    with pytest.raises(ValueError):
        make_settings(scanner_backend="test-clean")