"""Offline asset preparation only; never reads application data or starts services.

Remove the nine variable text runs from the supplied artwork, not white boxes
over selectable sample text. Keep all static vectors, embedded fonts and logos.
"""
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / "attached_assets/Bottle_Labelsss_1796035326911.pdf"
target = ROOT / "artifacts/api-server/backend/app/assets/bottle-label-static.pdf"
writer = PdfWriter(clone_from=source)
page = writer.pages[0]
content = ContentStream(page.get_contents(), page.pdf)
result, block = [], None
for operands, operator in content.operations:
    if operator == b"BT":
        block = []
    if block is not None:
        block.append((operands, operator))
        if operator == b"ET":
            variable = any(op == b"Tm" and (
                (100 < float(args[4]) < 125 and float(args[5]) in (36, 52, 60, 140, 156, 164))
                or (590 < float(args[4]) < 610 and float(args[5]) in (33, 49, 58))
            ) for args, op in block)
            if not variable:
                result.extend(block)
            block = None
    else:
        result.append((operands, operator))
content.operations = result
page.replace_contents(content)
with target.open("wb") as stream:
    writer.write(stream)
