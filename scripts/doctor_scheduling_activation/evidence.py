"""Consume independently reviewed recovery evidence; never create or restore backups."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import stat

from . import BINDING, PREDECESSOR, ROOT, TARGET, WORKSPACE, require

MAX_RECEIPT = 1024 * 1024


def sha(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "DUPLICATE_EVIDENCE_FIELD")
        result[key] = value
    return result


def private_path(filename):
    path = Path(filename)
    require(path.is_absolute() and path == path.resolve()
            and not path.is_relative_to(ROOT), "PRIVATE_CANONICAL_EXTERNAL_PATH_REQUIRED")
    parent = path.parent.stat()
    require(stat.S_ISDIR(parent.st_mode) and parent.st_uid == os.geteuid()
            and not parent.st_mode & 0o077, "PRIVATE_OPERATOR_DIRECTORY_REQUIRED")
    return path


def private_open(filename):
    path = private_path(filename)
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(descriptor)
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid()
                and not info.st_mode & 0o077, "PRIVATE_OPERATOR_FILE_REQUIRED")
        return os.fdopen(descriptor, "rb")
    except BaseException:
        os.close(descriptor)
        raise


def receipt(filename, approved_sha256, source_sha256):
    require(sha(approved_sha256) and sha(source_sha256), "REVIEWED_DIGESTS_REQUIRED")
    with private_open(filename) as stream:
        raw = stream.read(MAX_RECEIPT + 1)
    require(0 < len(raw) <= MAX_RECEIPT
            and hashlib.sha256(raw).hexdigest() == approved_sha256,
            "REVIEWED_RECOVERY_RECEIPT_BYTES_REQUIRED")
    value = json.loads(raw, object_pairs_hook=unique_object)
    require(isinstance(value, dict) and set(value) == {
        "format", "purpose", "recorded_at", "approval_reference", "target",
        "source_sha256", "routing_confirmed", "writers_stopped", "workflows_stopped",
        "key_recovery_confirmed", "archive", "restoration", "baseline",
    }, "EXACT_RECOVERY_RECEIPT_REQUIRED")
    require(type(value["format"]) is int and value["format"] == 1
            and value["purpose"] == "development-0124-to-0128"
            and value["source_sha256"] == source_sha256,
            "SCOPED_RECOVERY_RECEIPT_REQUIRED")
    require(value["target"] == dict(BINDING, workspace=WORKSPACE,
                                    predecessor=PREDECESSOR, target=TARGET),
            "INDEPENDENT_REVIEWED_TARGET_REQUIRED")
    require(isinstance(value["approval_reference"], str)
            and 0 < len(value["approval_reference"].strip()) <= 400,
            "INDEPENDENT_APPROVAL_REFERENCE_REQUIRED")
    require(all(value[field] is True for field in (
        "routing_confirmed", "writers_stopped", "workflows_stopped", "key_recovery_confirmed"
    )), "CURRENT_ROUTE_ISOLATION_AND_KEY_RECOVERY_ATTESTATIONS_REQUIRED")
    require(isinstance(value["recorded_at"], str), "DATED_RECOVERY_REVIEW_REQUIRED")
    recorded = datetime.fromisoformat(value["recorded_at"].replace("Z", "+00:00"))
    now = datetime.now(timezone.utc)
    require(recorded.tzinfo is not None
            and now - timedelta(hours=6) <= recorded <= now,
            "RECOVERY_REVIEW_MUST_BE_CURRENT_WITHIN_SIX_HOURS")
    archive = value["archive"]
    require(isinstance(archive, dict) and set(archive) == {
        "reference", "sha256", "authenticated_readback_verified", "anonymous_access_denied"
    } and isinstance(archive["reference"], str) and 0 < len(archive["reference"]) <= 1000
        and sha(archive["sha256"]) and archive["authenticated_readback_verified"] is True
        and archive["anonymous_access_denied"] is True, "VERIFIED_PRIVATE_ARCHIVE_REQUIRED")
    restoration = value["restoration"]
    require(isinstance(restoration, dict) and set(restoration) == {
        "cluster", "full_schema_verified", "full_data_verified", "reference"
    } and isinstance(restoration["cluster"], str) and restoration["cluster"].isdigit()
        and restoration["cluster"] != BINDING["cluster"]
        and restoration["full_schema_verified"] is True
        and restoration["full_data_verified"] is True
        and isinstance(restoration["reference"], str)
        and 0 < len(restoration["reference"]) <= 1000,
        "INDEPENDENT_FULL_RESTORATION_EVIDENCE_REQUIRED")
    baseline = value["baseline"]
    require(isinstance(baseline, dict) and set(baseline) == {
        "tables", "catalog_sha256", "sequences_sha256"
    } and isinstance(baseline["tables"], dict) and baseline["tables"]
        and sha(baseline["catalog_sha256"]) and sha(baseline["sequences_sha256"]),
        "COMPLETE_RECOVERY_BASELINE_REQUIRED")
    for name, item in baseline["tables"].items():
        require(isinstance(name, str) and isinstance(item, dict)
                and set(item) == {"rows", "sha256"} and type(item["rows"]) is int
                and item["rows"] >= 0 and sha(item["sha256"]),
                "INVALID_RECOVERY_TABLE_BASELINE")
    return value


def verify_archive(filename, expected_sha256):
    digest = hashlib.sha256()
    with private_open(filename) as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    require(digest.hexdigest() == expected_sha256, "RETAINED_ARCHIVE_BYTES_DIFFER")


def report_path(filename):
    path = private_path(filename)
    require(not path.exists() and not path.is_symlink(), "NEW_PRIVATE_REPORT_PATH_REQUIRED")
    return path


def write_report(path, content):
    """Create once and fsync; never overwrite existing or uncertain-run evidence."""
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(descriptor, "w") as stream:
        json.dump(content, stream, sort_keys=True)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)
