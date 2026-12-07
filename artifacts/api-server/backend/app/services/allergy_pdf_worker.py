"""Isolated, offline PDF inspection/extraction. stdout is a bounded JSON protocol."""
import csv
import io
import json
import os
import re
import resource
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

resource.setrlimit(resource.RLIMIT_AS, (768 * 1024 * 1024,) * 2)
resource.setrlimit(resource.RLIMIT_CPU, (45, 45))
resource.setrlimit(resource.RLIMIT_FSIZE, (16 * 1024 * 1024,) * 2)
resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))
sys.path[:0] = sys.argv[1:]
MAX_PAGES = 12
NUMBER = re.compile(r"(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,6})?")


def run_file(command, target, *, seconds=6):
    with open(target, "wb") as out:
        subprocess.run(command, stdout=out, stderr=subprocess.DEVNULL, check=True, timeout=seconds,
                       env={**os.environ, "OMP_THREAD_LIMIT": "1"})
    if Path(target).stat().st_size > 2 * 1024 * 1024:
        raise ValueError("output_limit")


def read_words(pdf, page, directory):
    from defusedxml import ElementTree
    target = str(directory / "text.xml")
    run_file(["pdftotext", "-f", str(page), "-l", str(page), "-bbox-layout", pdf, "-"], target)
    root = ElementTree.parse(target).getroot()
    words = []
    for el in root.iter():
        if el.tag.rsplit("}", 1)[-1] == "word" and el.text:
            words.append((float(el.attrib["xMin"]), float(el.attrib["yMin"]),
                          float(el.attrib["xMax"]), float(el.attrib["yMax"]), el.text, 100))
    if len(words) >= 8:
        return words, "text"
    if not shutil.which("tesseract"):
        return [], "ocr_unavailable"
    # A fixed resolution, page count, pixel cap and deadline bound local OCR.
    image = str(directory / "scan")
    subprocess.run(["pdftoppm", "-f", str(page), "-l", str(page), "-singlefile",
                    "-scale-to", "2000", "-png", pdf, image],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=8)
    target = str(directory / "ocr.tsv")
    run_file(["tesseract", image + ".png", "stdout", "--psm", "6", "tsv"], target, seconds=8)
    with open(target) as source:
        for row in csv.DictReader(source, delimiter="\t"):
            value = row.get("text", "").strip()
            if value and row["level"] == "5":
                x, y, w, h = (int(row[key]) for key in ("left", "top", "width", "height"))
                words.append((x, y, x + w, y + h, value, float(row["conf"])))
    return words, "ocr"


def proposals(words, page, method):
    # Row association is geometric and page-local. Never borrow the next row's
    # number to fill a blank. Ambiguous cells are missing, with raw text retained.
    groups = []
    for word in sorted(words, key=lambda w: (w[1], w[0])):
        cy = (word[1] + word[3]) / 2
        group = next((g for g in reversed(groups[-5:]) if abs(g[0] - cy) <= max(3, (word[3] - word[1]) * .45)), None)
        if group is None:
            group = [cy, []]
            groups.append(group)
        group[1].append(word)
    groups.sort(key=lambda g: g[0])
    evidence, proposed = [], []
    header = None
    for index, (_, cells) in enumerate(groups[:2000], 1):
        cells.sort(key=lambda w: w[0])
        text = " ".join(w[4] for w in cells)[:500]
        evidence.append(dict(page=page, row=index, text=text, method=method))
        labels = {w[4].lower().strip(":"): w for w in cells}
        if "wheal" in labels and "erythema" in labels:
            name = labels.get("allergens") or labels.get("allergen")
            if name and name[0] < labels["wheal"][0] < labels["erythema"][0]:
                header = (name, labels["wheal"], labels["erythema"])
            continue
        control = re.fullmatch(r"(Histamine|Saline)\s*:?\s*([0-9]+(?:\.[0-9]+)?)?(?:\s*mm)?", text, re.I)
        if control:
            value = control[2]
            proposed.append(dict(name=control[1].capitalize(), wheal=value if value and NUMBER.fullmatch(value) else None,
                                 erythema=None, source_page=page, source_row=index, raw_text=text,
                                 method=method, uncertain=True))
            continue
        if not header:
            continue
        name, wheal, erythema = header
        # Allergen-name column ends at the first intervening header, e.g. a
        # translation/photo column. Do not merge translated text into names.
        header_group = next((g[1] for g in groups if name in g[1]), [])
        next_x = min((w[0] for w in header_group if w[0] > name[2] + 2), default=wheal[0])
        name_words = [w[4] for w in cells if name[0] - 12 <= w[0] < next_x - 2]
        # Keep the actual label for explicit resolution; never silently shorten
        # a template's 240-character labels to the clinical 200-character limit.
        named = " ".join(name_words).strip()
        if not named or not any(c.isalpha() for c in named):
            continue
        middle = (wheal[2] + erythema[0]) / 2
        def number(left, right):
            items = [w for w in cells if left <= (w[0] + w[2]) / 2 < right]
            if len(items) != 1 or (method == "ocr" and items[0][5] < 90):
                return None
            value = items[0][4]
            return value if NUMBER.fullmatch(value) and float(value) <= 1000 else None
        proposed.append(dict(name=named, wheal=number(wheal[0] - 10, middle),
            erythema=number(middle, erythema[2] + 30), source_page=page, source_row=index,
            raw_text=text, method=method, uncertain=True))
    return proposed, evidence


def main():
    from pypdf import PdfReader
    from pypdf.generic import DictionaryObject, ArrayObject, NameObject, IndirectObject
    data = sys.stdin.buffer.read(10 * 1024 * 1024 + 1)
    if not data.startswith(b"%PDF-") or len(data) > 10 * 1024 * 1024:
        raise ValueError("invalid_pdf")
    reader = PdfReader(io.BytesIO(data), strict=True)
    if reader.is_encrypted:
        raise ValueError("encrypted_pdf")
    pages = len(reader.pages)
    if not 1 <= pages <= MAX_PAGES:
        raise ValueError("page_limit")
    if sum(len(t) for t in reader.xref.values()) > 15000:
        raise ValueError("object_limit")
    forbidden = {"/JavaScript", "/JS", "/EmbeddedFile", "/EmbeddedFiles", "/Launch",
                 "/OpenAction", "/AA", "/AcroForm", "/XFA", "/RichMedia", "/A", "/Encrypt"}
    visited, budget = set(), [0]
    def inspect(value, depth=0):
        budget[0] += 1
        if depth > 40 or budget[0] > 100000:
            raise ValueError("object_limit")
        if isinstance(value, IndirectObject):
            key = (value.idnum, value.generation)
            if key in visited:
                return
            visited.add(key)
            return inspect(value.get_object(), depth + 1)
        if isinstance(value, NameObject) and str(value) in forbidden:
            raise ValueError("unsafe_pdf")
        if isinstance(value, DictionaryObject):
            for key, item in value.items():
                inspect(key, depth + 1)
                inspect(item, depth + 1)
        elif isinstance(value, ArrayObject):
            for item in value:
                inspect(item, depth + 1)
    # Resolve every object, including compressed/escaped names, not only a raw
    # byte regex or currently reachable page tree.
    for generation, table in reader.xref.items():
        for identifier in table:
            if identifier:
                inspect(IndirectObject(identifier, generation, reader))
    for identifier in reader.xref_objStm:
        inspect(IndirectObject(identifier, 0, reader))
    if sys.argv[-1:] == ["--validate"]:
        print(json.dumps(dict(valid=True, pages=pages)))
        return
    result = dict(state="manual_required", message="Review the source and enter values manually.",
                  pages=pages, proposals=[], evidence=[])
    with tempfile.TemporaryDirectory(prefix="allergy-extract-") as temp:
        directory = Path(temp)
        pdf = str(directory / "source.pdf")
        Path(pdf).write_bytes(data)
        for page in range(1, pages + 1):
            words, method = read_words(pdf, page, directory)
            items, evidence = proposals(words, page, method)
            result["proposals"].extend(items)
            result["evidence"].extend(evidence)
            if len(result["proposals"]) > 200 or len(result["evidence"]) > 2000:
                raise ValueError("row_limit")
    if result["proposals"]:
        result.update(state="proposed", message="Unverified extraction proposals only. Check every name, measurement and source row; unreadable cells stay missing.")
    elif not result["evidence"]:
        result["message"] = "No readable local text/OCR output. Local OCR may be unavailable or handwriting unreadable; use the original report and manual entry."
    rendered = json.dumps(result, ensure_ascii=True)
    if len(rendered) > 500000:
        raise ValueError("output_limit")
    print(rendered)


if __name__ == "__main__":
    try:
        main()
    except BaseException as exc:
        # Never emit parser diagnostics, filenames or patient content on errors.
        code = str(exc) if isinstance(exc, ValueError) and re.fullmatch("[a-z_]{1,32}", str(exc)) else "unreadable_pdf"
        print(json.dumps({"error": code}))
