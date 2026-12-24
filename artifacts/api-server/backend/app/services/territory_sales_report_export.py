"""Territory Sales Summary files, in the Reports export style. Complete or not at all."""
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
from app.services.immunotherapy import ImmError
from app.services.order_details_export import FONT, _sheet
from app.services.territory_sales_report import FIGURE_LABELS, FIGURES, LEVELS, TYPE_LABELS

TITLE = "Territory Sales Summary"
LEVEL_LABELS = {"zone": "Zone", "hq": "HQ", "area": "Area"}


def _fail(message):
    raise ImmError(message, 422, "territory_sales_report_export")


def _date(value):
    preferences = current_preferences.get()
    return calendar(value, preferences) if preferences else value


def _text(value):
    return "—" if value is None else str(value)


def _levels(view):
    return LEVELS[:LEVELS.index(view) + 1]


def _lines(applied):
    return [("From", _date(applied["start"])), ("To", _date(applied["end"])), *applied["lines"]]


def table(rows, totals, view):
    """Flat headers and rows, ending with the Total row."""
    levels = _levels(view)
    kinds = list(totals["orders"]["byType"])
    headers = [LEVEL_LABELS[level] for level in levels]
    for figure in FIGURES:
        name = FIGURE_LABELS[figure] + ("" if figure == "orders" else " (INR)")
        headers += [f"{name} - Total", *[f"{name} - {TYPE_LABELS[kind]}" for kind in kinds]]

    def values(record):
        found = []
        for figure in FIGURES:
            found += [_text(record[figure]["total"]),
                      *[_text(record[figure]["byType"][kind]) for kind in kinds]]
        return found

    body = [[row[level]["name"] for level in levels] + values(row) for row in rows]
    body.append(["Total"] + [""] * (len(levels) - 1) + values(totals))
    return headers, body


def csv_bytes(rows, totals, applied, view):
    headers, body = table(rows, totals, view)
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    for record in [headers, *body, [], *_lines(applied)]:
        writer.writerow([_plain_tabular_cell(v) for v in record])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(rows, totals, applied, view):
    headers, body = table(rows, totals, view)
    book = Workbook()
    try:
        first = book.active
        first.title = "Territories"
        _sheet(first, headers, body,
               [24] * len(_levels(view)) + [22] * (len(headers) - len(_levels(view))))
        _sheet(book.create_sheet("Filters"), ["Filter", "Value"],
               [list(line) for line in _lines(applied)], [18, 60])
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. Use CSV.")
    finally:
        book.close()


def pdf_bytes(rows, totals, applied, view):
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = (set(pdfmetrics.getFont(FONT).face.charToGlyph)
                 & set(pdfmetrics.getFont(FONT + "Bold").face.charToGlyph))
    body = ParagraphStyle("body", fontName=FONT, fontSize=7.5, leading=10, splitLongWords=True)
    bold = ParagraphStyle("bold", parent=body, fontName=FONT + "Bold")
    header = ParagraphStyle("header", parent=bold, textColor=colors.white)
    accent = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")
    width = landscape(A4)[0] - 60
    levels = _levels(view)
    kinds = list(totals["orders"]["byType"])

    def paragraph(value, style=body):
        value = str(value).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
        # Never substitute or drop a glyph in a published file.
        if any(char != "\n" and (ord(char) < 32 or ord(char) not in supported) for char in value):
            _fail("A saved value contains a character the PDF cannot show. Use XLSX or CSV.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    def figures(record):
        return [paragraph("\n".join([f"Total: {_text(record[figure]['total'])}",
                                     *[f"{TYPE_LABELS[kind]}: {_text(record[figure]['byType'][kind])}"
                                       for kind in kinds]])) for figure in FIGURES]

    data = [[paragraph(v, header) for v in
             [LEVEL_LABELS[level] for level in levels] + [FIGURE_LABELS[f] for f in FIGURES]]]
    data += [[paragraph(row[level]["name"]) for level in levels] + figures(row) for row in rows]
    data.append([paragraph("Total", bold)] + [""] * (len(levels) - 1) + figures(totals))
    weights = [1.1] * len(levels) + [0.9, 1.5, 1.5, 1.5, 1.5]
    grid = LongTable(data, colWidths=[width * w / sum(weights) for w in weights], repeatRows=1,
                     hAlign="LEFT")
    grid.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("SPAN", (0, -1), (len(levels) - 1, -1)),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title=TITLE, author="")
    story = [paragraph(TITLE, ParagraphStyle("heading", parent=bold, fontSize=14, leading=18))]
    story += [paragraph(f"{label}: {value}") for label, value in _lines(applied)]
    story += [Spacer(1, 6), grid]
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
