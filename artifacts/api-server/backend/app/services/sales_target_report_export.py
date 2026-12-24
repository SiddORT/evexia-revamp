"""Sales Target Report files, in the Reports export style. Complete or not at all."""
import csv
import io
from html import escape
from pathlib import Path

import reportlab
from openpyxl import Workbook
from openpyxl.utils.exceptions import IllegalCharacterError
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle
from reportlab.platypus.doctemplate import LayoutError

from app.services.export_presentation import (
    EXPORT_THEMES, _plain_tabular_cell, calendar, current_preferences, resolve_export_theme,
)
from app.services.order_details_export import FONT, _fail, _person, _sheet

HEADERS = ["MR", "Zone", "HQ", "Areas", "Target set (INR)", "Achieved (INR)", "Total sales (INR)"]
TYPE_LABELS = {"IT": "Immunotherapy", "Kit": "KIT", "SPT": "SPT", "Lupin": "Lupin"}


def _date(value):
    preferences = current_preferences.get()
    return calendar(value, preferences) if preferences else value


def context(period, note):
    """The period, order type and any history note, shared by every format."""
    dates = f"{_date(period['dateFrom'])} to {_date(period['dateTo'])}"
    if period["mode"] == "range":
        label = f"Date range {dates}"
    else:
        year = period["year"]
        part = "Full year" if period["period"] == "all" else period["period"]
        label = f"FY {year}-{str(year + 1)[-2:]}, {part} ({dates})"
    lines = [("Period", label),
             ("Order type", TYPE_LABELS.get(period["orderType"], "All"))]
    if note:
        lines.append(("Note", note))
    return lines


def columns(row):
    names = lambda values: ", ".join(values) or "—"
    return [_person(row["mr"]), names(row["zones"]), names(row["headquarters"]), names(row["areas"]),
            row["target"] or "No target", row["achieved"], row["totalSales"]]


def csv_bytes(rows, period, note):
    lines = context(period, note)
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(HEADERS + [label for label, _ in lines])
    for row in rows:
        writer.writerow([_plain_tabular_cell(v) for v in columns(row) + [value for _, value in lines]])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(rows, period, note):
    book = Workbook()
    try:
        first = book.active
        first.title = "Sales Targets"
        _sheet(first, HEADERS, [columns(row) for row in rows], [36, 24, 24, 36, 20, 20, 20])
        _sheet(book.create_sheet("About"), ["Field", "Value"],
               [list(line) for line in context(period, note)], [18, 90])
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. Use CSV.")
    finally:
        book.close()


def pdf_bytes(rows, period, note):
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = (set(pdfmetrics.getFont(FONT).face.charToGlyph)
                 & set(pdfmetrics.getFont(FONT + "Bold").face.charToGlyph))
    body = ParagraphStyle("body", fontName=FONT, fontSize=8, leading=11, splitLongWords=True)
    bold = ParagraphStyle("bold", parent=body, fontName=FONT + "Bold")
    header = ParagraphStyle("header", parent=bold, textColor=colors.white)
    accent = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")
    width = landscape(A4)[0] - 72

    def paragraph(value, style=body):
        value = str(value).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
        # Never substitute or drop a glyph in a published file.
        if any(char != "\n" and (ord(char) < 32 or ord(char) not in supported) for char in value):
            _fail("A saved value contains a character the PDF cannot show. Use XLSX or CSV.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title="Sales Target Report", author="")
    story = [paragraph("Sales Target Report", ParagraphStyle("heading", parent=bold, fontSize=14, leading=18))]
    story += [paragraph(f"{label}: {value}") for label, value in context(period, note)]
    weights = (2, 1.3, 1.3, 2, 1.2, 1.2, 1.2)
    table = LongTable(
        [[paragraph(v, header) for v in HEADERS], *[[paragraph(v) for v in columns(row)] for row in rows]],
        colWidths=[width * weight / sum(weights) for weight in weights], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
    story += [Spacer(1, 6), table]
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
