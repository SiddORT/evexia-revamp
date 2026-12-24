"""Inventory report files, in the report export style. Complete or not at all."""
import csv
import io
from datetime import date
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
    EXPORT_THEMES, _plain_tabular_cell, calendar, current_preferences, resolve_export_theme,
)
from app.services.immunotherapy import ImmError
from app.services.order_details_export import FONT, _sheet


def _fail(message):
    raise ImmError(message, 422, "inventory_report_export")


def _date(value):
    preferences = current_preferences.get()
    return calendar(value, preferences) if preferences else value


def _headers(data):
    return ["Sr. No.", *[f"{c['label']} (INR)" if c["type"] == "money" else c["label"] for c in data["columns"]]]


def _rows(data):
    result = []
    for number, cells in enumerate(data["rows"], 1):
        record = [str(number)]
        for column in data["columns"]:
            value = cells[column["key"]]
            if value is None:
                value = "—"
            elif column["type"] == "date":
                value = _date(value)
            record.append(str(value))
        result.append(record)
    return result


def _summary(data):
    """Applied filters, then the card totals."""
    filters = [[label, _date(value.isoformat()) if isinstance(value, date) else value]
               for label, value in data["filters"]]
    cards = [[f"{c['label']} (INR)" if c["type"] == "money" else c["label"],
              f"{c['value']} ({c['note']})" if c["note"] else str(c["value"])] for c in data["cards"]]
    return filters, cards


def _totals(data):
    return [[row["allergen"], row["quantity"]] for row in data["totals"] or []]


def csv_bytes(data):
    filters, cards = _summary(data)
    records = [_headers(data), *_rows(data), [], *filters, [], *cards]
    if data["totals"] is not None:
        records += [[], ["Allergen", "Total quantity"], *_totals(data)]
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    for record in records:
        writer.writerow([_plain_tabular_cell(v) for v in record])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(data):
    book = Workbook()
    try:
        first = book.active
        first.title = data["title"].replace("&", "and")[:31]
        _sheet(first, _headers(data), _rows(data), [8, *[24] * len(data["columns"])])
        filters, cards = _summary(data)
        _sheet(book.create_sheet("Summary"), ["Field", "Value"], [*filters, *cards], [44, 60])
        if data["totals"] is not None:
            _sheet(book.create_sheet("By allergen"), ["Allergen", "Total quantity"], _totals(data), [44, 24])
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
        # The Vera fonts hold these plain forms; never substitute saved text otherwise.
        if any(char != "\n" and (ord(char) < 32 or ord(char) not in supported) for char in value):
            _fail("A saved value contains a character the PDF cannot show. Use XLSX or CSV.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    def table(headers, rows, widths, amounts=()):
        result = LongTable(
            [[paragraph(v, header) for v in headers],
             *[[paragraph(v, number if i in amounts else body) for i, v in enumerate(row)] for row in rows]],
            colWidths=widths, repeatRows=1, hAlign="LEFT")
        result.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
        return result

    width = landscape(A3)[0] - 72
    weights = [0.45, *[1.5 if c["type"] == "text" else 1 for c in data["columns"]]]
    amounts = {i for i, c in enumerate(data["columns"], 1) if c["type"] in ("money", "number")}
    filters, cards = _summary(data)
    story = [paragraph(data["title"], ParagraphStyle("heading", parent=bold, fontSize=14, leading=18,
                                                     spaceAfter=8)),
             paragraph("   ".join(f"{label}: {value}" for label, value in filters)),
             paragraph("   ".join(f"{label}: {value}" for label, value in cards), bold),
             Spacer(1, 8),
             table(_headers(data), _rows(data), [width * w / sum(weights) for w in weights], amounts)]
    if data["totals"]:
        story += [Spacer(1, 10), table(["Allergen", "Total quantity"], _totals(data), [width * .4, width * .2])]
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A3), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title=data["title"], author="")
    try:
        document.build(story)
    except LayoutError:
        _fail("A saved value is too large for a PDF page. Use XLSX or CSV.")
    return output.getvalue()


BUILDERS = {
    "csv": (csv_bytes, "text/csv; charset=utf-8"),
    "xlsx": (xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    "pdf": (pdf_bytes, "application/pdf"),
}
