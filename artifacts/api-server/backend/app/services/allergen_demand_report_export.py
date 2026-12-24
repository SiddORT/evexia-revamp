"""Monthly Allergen Demand Report files. Complete or not at all."""
import csv
import io
from html import escape
from pathlib import Path

import reportlab
from openpyxl import Workbook
from openpyxl.utils.exceptions import IllegalCharacterError
from reportlab.lib import colors
from reportlab.lib.pagesizes import A3, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle
from reportlab.platypus.doctemplate import LayoutError

from app.services.export_presentation import (
    EXPORT_THEMES, MONTHS, _plain_tabular_cell, resolve_export_theme,
)
from app.services.immunotherapy import ImmError
from app.services.order_details_export import FONT, _sheet

TITLE = "Monthly Allergen Demand Report"
LABEL_COLUMNS = {"allergen": [("Allergen", "name"), ("Category", "category")],
                 "category": [("Category", "name")],
                 "territory": [("Zone", "zone"), ("HQ", "hq"), ("Area", "area")]}
MONTHS_PER_PAGE = 12


def _fail(message):
    raise ImmError(message, 422, "allergen_demand_export")


def _month(value):
    year, month = value.split("-")
    return f"{MONTHS[int(month) - 1]} {year}"


def _headers(data):
    return ["Sr No.", *[title for title, _ in LABEL_COLUMNS[data["view"]]],
            *[_month(m) for m in data["months"]], "Period total"]


def _rows(data):
    return [[str(number), *[row[key] for _, key in LABEL_COLUMNS[data["view"]]],
             *[str(value) for value in row["counts"]], str(row["total"])]
            for number, row in enumerate(data["items"], 1)]


def _summary(data):
    filters = [("Orders", "Immunotherapy"), ("From month", _month(data["months"][0])),
               ("To month", _month(data["months"][-1])), *data["filters"]]
    summary = data["summary"]
    totals = [("Distinct orders", str(summary["orders"])), ("Allergens", str(summary["allergens"])),
              ("Categories", str(summary["categories"]))]
    return filters, totals


def csv_bytes(data):
    filters, totals = _summary(data)
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    for record in [_headers(data), *_rows(data), [], *filters, [], *totals]:
        writer.writerow([_plain_tabular_cell(v) for v in record])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(data):
    book = Workbook()
    try:
        first = book.active
        first.title = "Allergen Demand"
        labels = len(LABEL_COLUMNS[data["view"]])
        _sheet(first, _headers(data), _rows(data), [8, *[30] * labels, *[12] * len(data["months"]), 14])
        filters, totals = _summary(data)
        _sheet(book.create_sheet("Summary"), ["Filter or total", "Value"], [*filters, *totals], [30, 50])
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. Use CSV.")
    finally:
        book.close()


def pdf_bytes(data):
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = (set(pdfmetrics.getFont(FONT).face.charToGlyph)
                 & set(pdfmetrics.getFont(FONT + "Bold").face.charToGlyph))
    body = ParagraphStyle("body", fontName=FONT, fontSize=7.5, leading=10, splitLongWords=True)
    number = ParagraphStyle("number", parent=body, alignment=2)
    bold = ParagraphStyle("bold", parent=body, fontName=FONT + "Bold")
    header = ParagraphStyle("header", parent=bold, textColor=colors.white)
    accent = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")

    def paragraph(value, style=body):
        value = str(value).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
        # Never substitute or drop a glyph in a published file.
        if any(char != "\n" and (ord(char) < 32 or ord(char) not in supported) for char in value):
            _fail("A saved value contains a character the PDF cannot show. Use XLSX or CSV.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    headers, rows = _headers(data), _rows(data)
    filters, totals = _summary(data)
    story = [paragraph(TITLE, ParagraphStyle("heading", parent=bold, fontSize=14, leading=18, spaceAfter=8)),
             paragraph("   ".join(f"{label}: {value}" for label, value in filters)),
             paragraph("   ".join(f"{label}: {value}" for label, value in totals), bold)]
    # A long period continues in further tables that repeat the row labels.
    fixed = 1 + len(LABEL_COLUMNS[data["view"]])
    for start in range(0, len(data["months"]), MONTHS_PER_PAGE):
        end = min(start + MONTHS_PER_PAGE, len(data["months"]))
        columns = [*range(fixed), *range(fixed + start, fixed + end)]
        if end == len(data["months"]):
            columns.append(len(headers) - 1)
        weights = [24 if i == 0 else 100 if i < fixed else 56 for i in columns]
        scale = min(1, (landscape(A3)[0] - 72) / sum(weights))
        table = LongTable(
            [[paragraph(headers[i], header) for i in columns],
             *[[paragraph(row[i], number if i >= fixed else body) for i in columns] for row in rows]],
            colWidths=[width * scale for width in weights], repeatRows=1, hAlign="LEFT")
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
        story += [Spacer(1, 10), table]
    output = io.BytesIO()
    pdf = SimpleDocTemplate(output, pagesize=landscape(A3), leftMargin=30, rightMargin=30,
                            topMargin=30, bottomMargin=30, title=TITLE, author="")
    try:
        pdf.build(story)
    except LayoutError:
        _fail("A saved value is too large for a PDF page. Use XLSX or CSV.")
    return output.getvalue()


BUILDERS = {
    "csv": (csv_bytes, "text/csv; charset=utf-8"),
    "xlsx": (xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    "pdf": (pdf_bytes, "application/pdf"),
}
