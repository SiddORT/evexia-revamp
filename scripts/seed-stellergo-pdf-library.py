#!/usr/bin/env python3
"""Explicit development-only Stellergo data seed; never imported by app startup."""
from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import uuid
from urllib.parse import urlparse

import httpx

ROOT = Path(__file__).resolve().parents[1]
SEED = ROOT / "seeds/stellergo"
SOURCE_SHA256 = "a7251ada32ae6c5d9718fe5bf3993b93d03b18d97fe8f99d20cabd399e82471d"
LANGUAGES = {"english": "English", "marathi": "Marathi", "hindi": "Hindi"}


def checksum(data):
    return hashlib.sha256(data).hexdigest()


def source_rows():
    with (SEED / "source-names.tsv").open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))
    if [int(row["number"]) for row in rows] != list(range(1, 201)):
        raise ValueError("Seed must account for exactly source rows 1–200.")
    pages = json.loads((SEED / "photo-regions.json").read_text())["pages"]
    for row in rows:
        row["number"] = int(row["number"])
        row["id"] = str(uuid.uuid5(uuid.NAMESPACE_URL,
                                  f"stellergo-source:{SOURCE_SHA256}:row:{row['number']}"))
        row["page"] = next(p["page"] for p in pages if p["first"] <= row["number"] <= p["last"])
    return rows


def prepare_photos(pdf):
    """One-time local extraction; retain only reviewed photo interiors, not scans."""
    from PIL import Image
    if checksum(pdf.read_bytes()) != SOURCE_SHA256:
        raise ValueError("PDF does not match the reviewed source. Nothing extracted.")
    regions = json.loads((SEED / "photo-regions.json").read_text())["pages"]
    (SEED / "photos").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="stellergo-photo-source-") as directory:
        prefix = str(Path(directory) / "scan")
        subprocess.run(["pdfimages", "-f", "2", "-l", "12", "-j", str(pdf), prefix],
                       check=True, capture_output=True)
        for page in regions:
            image = Image.open(f"{prefix}-{page['page'] - 2:03}.jpg")
            rw, rh = page["reference"]
            image = image.resize((rw, rh), Image.Resampling.LANCZOS)
            bounds = page["boundaries"]
            xl0, xr0, xl1, xr1 = page["x"]
            start, end = sum(bounds[0]) / 2, sum(bounds[-1]) / 2
            for offset, number in enumerate(range(page["first"], page["last"] + 1)):
                if number >= 199:
                    continue  # Source has no photograph, not even a placeholder.
                yl, yr = bounds[offset]
                bl, br = bounds[offset + 1]
                ft, fb = ((yl + yr) / 2 - start) / (end - start), ((bl + br) / 2 - start) / (end - start)
                left_top, right_top = xl0 + (xl1 - xl0) * ft, xr0 + (xr1 - xr0) * ft
                left_bottom, right_bottom = xl0 + (xl1 - xl0) * fb, xr0 + (xr1 - xr0) * fb
                # Interior-only quadrilateral: remove table rules and adjacent text.
                quad = (left_top + 4, yl + 4, left_bottom + 4, bl - 4,
                        right_bottom - 4, br - 4, right_top - 4, yr + 4)
                width = round(min(right_top - left_top, right_bottom - left_bottom) - 8)
                height = round(min(bl - yl, br - yr) - 8)
                crop = image.transform((width, height), Image.Transform.QUAD, quad,
                                       Image.Resampling.BICUBIC)
                crop.save(SEED / "photos" / f"{number:03}.jpg", quality=95, subsampling=0)
    print("Prepared 198 source-photo interiors. Visual approval is required before --apply.")


class ApiFailure(Exception):
    def __init__(self, status):
        self.status = status
        super().__init__(f"Protected API returned HTTP {status}; no write was retried.")


class Api:
    def __init__(self, base):
        parsed = urlparse(base)
        if (parsed.scheme != "http" or parsed.hostname not in {"localhost", "127.0.0.1"}
                or parsed.path.rstrip("/") != "/api/v1" or parsed.username or parsed.password
                or parsed.query or parsed.fragment):
            raise ValueError("Only an explicit local development API URL ending /api/v1 is permitted.")
        self.client = httpx.Client(base_url=base.rstrip("/") + "/", timeout=45,
                                   follow_redirects=False, trust_env=False)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        self.client.headers["Origin"] = origin
        identifier = os.environ.get("EVEXIA_INSPECTION_LOGIN")
        password = os.environ.get("EVEXIA_INSPECTION_PASSWORD")
        if not identifier or not password:
            raise ValueError("Configure the existing inspection login secrets; do not put credentials in arguments.")
        login = self.client.post("auth/login", json=dict(identifier=identifier, password=password,
                                                        identity_kind="admin", remember_me=False))
        if login.status_code != 200:
            raise ApiFailure(login.status_code)
        self.client.headers["Authorization"] = "Bearer " + login.json()["access_token"]

    def call(self, method, path, **kwargs):
        response = self.client.request(method, path, **kwargs)
        if response.status_code == 401:
            renewed = self.client.post("auth/refresh")
            if renewed.status_code != 200:
                raise ApiFailure(renewed.status_code)
            self.client.headers["Authorization"] = "Bearer " + renewed.json()["access_token"]
            # Authentication rejected this request before application work.
            response = self.client.request(method, path, **kwargs)
        if not response.is_success:
            raise ApiFailure(response.status_code)
        if response.status_code == 204 or not response.content:
            return None
        return response.json() if "application/json" in response.headers.get("content-type", "") else response.content

    def paged(self, path, limit=100):
        result = []
        for offset in range(0, 10001, limit):
            page = self.call("GET", path, params=dict(limit=limit, offset=offset))
            result.extend(page["items"])
            if len(result) >= page["total"]:
                return result
        raise ValueError("Listing exceeded the reviewed 10,000-record bound; stopped.")

    def entry(self, record_id):
        try:
            return self.call("GET", "admin/stellergo/allergens/" + record_id)
        except ApiFailure as error:
            if error.status == 404:
                return None
            raise

    def close(self):
        # End only the seed's own independent authenticated session.
        try:
            self.call("POST", "auth/logout")
        finally:
            self.client.close()


def equivalent(entry, desired):
    return entry["name"] == desired["name"] and entry["texts"] == desired["texts"]


def save_report(report, path):
    report["counts"] = dict(collections.Counter(row["outcome"] for row in report["rows"]))
    report["incomplete_rows"] = [row["number"] for row in report["rows"]
                                 if row.get("missing_languages") or row.get("missing_photo")]
    temporary = path.with_suffix(".pending.json")
    temporary.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(path)


def run(args):
    rows = source_rows()
    if args.prepare_photos:
        prepare_photos(args.prepare_photos)
        return
    if args.approve_reviewed_photos:
        approved = {str(row["number"]): checksum((SEED / "photos" / f"{row['number']:03}.jpg").read_bytes())
                    for row in rows if row["number"] < 199}
        (SEED / "photo-checksums.json").write_text(json.dumps(approved, indent=2) + "\n")
        print("Recorded checksums for 198 visually reviewed source-photo crops.")
        return
    # Verify all seed images against the human-approved checksums before any login/write.
    approved = json.loads((SEED / "photo-checksums.json").read_text())
    photos = {}
    for row in rows:
        n = row["number"]
        if n < 199:
            photos[n] = (SEED / "photos" / f"{n:03}.jpg").read_bytes()
            if checksum(photos[n]) != approved[str(n)]:
                raise ValueError(f"Source row {n}: photograph differs from the reviewed crop.")
    report = dict(source_sha256=SOURCE_SHA256, applied=args.apply, rows=[
        dict(number=row["number"], page=row["page"], name=row["english"], id=row["id"],
             outcome="not_processed", clarification=row["clarification"]) for row in rows])
    args.report.parent.mkdir(parents=True, exist_ok=True)
    api = Api(args.api)
    try:
        languages = api.paged("admin/stellergo/languages")
        if args.apply and args.create_marathi and not any(l["name"] == "Marathi" for l in languages):
            # Include inactive choices in the admission check; never create around a retired record.
            existing = api.paged("admin/languages")
            if any(l["name"].strip().casefold() == "marathi" for l in existing):
                raise ValueError("An unavailable Marathi record already exists; explicit administrator resolution required.")
            try:
                api.call("POST", "admin/languages", json={"name": "Marathi"})
            except (httpx.HTTPError, ApiFailure):
                # Unknown creates are reconciled, never automatically replayed.
                languages = api.paged("admin/stellergo/languages")
                if not any(l["name"] == "Marathi" for l in languages):
                    raise
            languages = api.paged("admin/stellergo/languages")
        ids = {}
        for column, label in LANGUAGES.items():
            matches = [l["id"] for l in languages if l["name"] == label]
            if len(matches) != 1:
                raise ValueError(f"Exactly one active {label} Language Master choice is required.")
            ids[column] = matches[0]
        report["languages"] = ids
        library = api.paged("admin/stellergo/allergens")
        templates_before = api.paged("admin/stellergo", limit=25)
        report["library_total_before"] = len(library)
        for row, result in zip(rows, report["rows"]):
            n, record_id = row["number"], row["id"]
            desired = dict(id=record_id, expected_revision=0, name=row["english"],
                           texts={ids[col]: row[col] for col in LANGUAGES if row[col]})
            result["missing_languages"] = [LANGUAGES[col] for col in LANGUAGES if not row[col]]
            current = api.entry(record_id)
            is_new = False
            if current and not equivalent(current, desired):
                result["outcome"] = "conflicting"
                result["reason"] = "Stable source identity has different saved names; not overwritten."
                save_report(report, args.report)
                continue
            if current is None:
                candidates = [v for v in library if v["name"].strip().casefold() == desired["name"].strip().casefold()]
                same = [v for v in candidates if equivalent(v, desired)]
                if len(same) == 1 and len(candidates) == 1:
                    current = api.entry(same[0]["id"])
                    if not current or not equivalent(current, desired):
                        raise ValueError(f"Source row {n}: existing equivalent changed during reconciliation.")
                    result.update(id=current["id"], outcome="already_present",
                                  missing_photo=not current.get("photo"))
                    save_report(report, args.report)
                    continue  # Never attach/replace an existing equivalent's photo.
                if candidates:
                    result.update(outcome="conflicting", reason="Existing same-name or multiple equivalent entries need explicit review.")
                    save_report(report, args.report)
                    continue
                if not args.apply:
                    result.update(outcome="would_import", missing_photo=n >= 199)
                    continue
                try:
                    current = api.call("POST", "admin/stellergo/allergens", json=desired)
                    is_new = True
                except (httpx.HTTPError, ApiFailure):
                    current = api.entry(record_id)
                    if not current or not equivalent(current, desired) or current["revision"] != 1:
                        raise
                    is_new = True
                library.append(current)
            if n < 199:
                expected_sha = approved[str(n)]
                photo = current.get("photo")
                if photo and (photo["checksum"] != expected_sha or photo["state"] != "verified"):
                    result.update(outcome="conflicting", reason="Saved photograph differs; not replaced.")
                    save_report(report, args.report)
                    continue
                if not photo and args.apply:
                    if current["revision"] != 1 or current["photos"]:
                        result.update(outcome="conflicting", reason="Incomplete entry was edited; no automatic photo attachment.")
                        save_report(report, args.report)
                        continue
                    try:
                        current = api.call("POST", f"admin/stellergo/allergens/{record_id}/photos",
                                           params=dict(expected_revision=1, filename=f"source-row-{n:03}.jpg"),
                                           content=photos[n], headers={"Content-Type": "image/jpeg"})
                    except (httpx.HTTPError, ApiFailure):
                        current = api.entry(record_id)
                        result.update(outcome="imported_incomplete" if is_new else "already_present_incomplete",
                                      missing_photo=not (current and current.get("photo")))
                        save_report(report, args.report)
                        if not (current and current.get("photo") and current["photo"]["checksum"] == expected_sha):
                            raise  # Scanner/storage/revision blocker: do not bypass or continue uploads.
            # Bounded authoritative read-back, including stored-byte integrity through the protected reader.
            current = api.entry(record_id)
            if not current or not equivalent(current, desired):
                raise ValueError(f"Source row {n}: saved-name read-back did not match.")
            photo = current.get("photo")
            if n < 199 and photo:
                stored = api.call("GET", f"admin/stellergo/allergens/{record_id}/photos/{photo['id']}")
                if (photo["state"] != "verified" or checksum(stored) != approved[str(n)]
                        or len(stored) != photo["size"]):
                    raise ValueError(f"Source row {n}: stored photograph could not be confirmed.")
            result.update(outcome="imported" if is_new else "already_present",
                          revision=current["revision"], missing_photo=not photo)
            if photo:
                result["photo"] = {k: photo[k] for k in ("id", "checksum", "size", "state")}
            save_report(report, args.report)
            print(f"Source row {n}: {result['outcome']}", flush=True)
        final = api.paged("admin/stellergo/allergens")
        report["library_total_after"] = len(final)
        report["saved_templates_unchanged"] = api.paged("admin/stellergo", limit=25) == templates_before
        if not report["saved_templates_unchanged"]:
            raise ValueError("Saved template listing changed during import; investigate without reverting anything.")
    except (ApiFailure, httpx.HTTPError, ValueError) as error:
        # Never serialize network exception strings, credentials, headers or response bodies.
        report["blocker"] = str(error) if isinstance(error, (ApiFailure, ValueError)) else "Transport failed; no uncertain write was retried."
        raise
    finally:
        save_report(report, args.report)
        api.close()
    print(json.dumps(dict(counts=report["counts"], incomplete_rows=report["incomplete_rows"])))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", default="http://127.0.0.1:8080/api/v1")
    parser.add_argument("--apply", action="store_true", help="Explicitly save source entries and verified photographs.")
    parser.add_argument("--create-marathi", action="store_true", help="Separately approved Language Master addition.")
    parser.add_argument("--prepare-photos", type=Path, help="Extract reviewed photo-only regions from the exact original PDF.")
    parser.add_argument("--approve-reviewed-photos", action="store_true",
                        help="Record crop checksums only after visually reviewing every source-photo crop.")
    parser.add_argument("--report", type=Path, default=SEED / "last-run.json")
    options = parser.parse_args()
    try:
        run(options)
    except (ApiFailure, ValueError, httpx.HTTPError) as failure:
        print(str(failure) if isinstance(failure, (ApiFailure, ValueError)) else "Transport failed; inspect the source-numbered report.")
        raise SystemExit(1) from None
