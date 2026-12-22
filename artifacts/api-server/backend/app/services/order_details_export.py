"""Order Details files. Each is built completely in memory or not at all."""
import csv
import io
from html import escape
from pathlib import Path

import reportlab
from openpyxl import Workbook
from openpyxl.styles import Alignment
from openpyxl.utils import get_column_letter
from openpyxl.utils.exceptions import IllegalCharacterError
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle
from reportlab.platypus.doctemplate import LayoutError

from app.services.export_presentation import (
    EXPORT_THEMES, _plain_tabular_cell, calendar, current_preferences, resolve_export_theme, style_header_row,
)
from app.services.immunotherapy import ImmError

HEADERS = ["Order ID", "Order date", "Order type", "Patient", "MR", "Doctor", "Status",
           "Amount (INR)", "Paid (INR)", "Due (INR)"]
FONT = "EvexiaOrderDetailsVera"


def _fail(message):
    raise ImmError(message, 422, "order_details_export")


def _person(value):
    name, code = value.get("name") or "—", value.get("code")
    return f"{name} ({code})" if code else name


def _people(values):
    if values is None:
        return "Unavailable"
    return "; ".join(map(_person, values)) or "—"


def columns(order):
    preferences = current_preferences.get()
    date = calendar(order["date"], preferences) if preferences else order["date"]
    person = lambda value: _person(value) if value else "Unavailable"
    return [order["number"], date, order["type"], _people(order["patients"]), person(order["mr"]),
            person(order["doctor"]), order["status"], order["amount"], order["paid"] or "—",
            order["due"] or "—"]


def _details_text(order):
    if order["details"] is None:
        return "Unavailable"
    sections = []
    for section in order["details"]:
        parts = [f"{label}: {value}" for label, value in section["fields"]]
        parts += [", ".join(f"{name}: {value}" for name, value in zip(section["columns"], row))
                  for row in section["rows"]]
        sections.append(f"{section['title']} — " + "; ".join(parts))
    return " | ".join(sections)


def csv_bytes(orders):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(HEADERS + ["Details"])
    for order in orders:
        writer.writerow([_plain_tabular_cell(v) for v in columns(order) + [_details_text(order)]])
    return output.getvalue().encode("utf-8-sig")


def _sheet(sheet, headers, rows, widths):
    for index, record in enumerate([headers, *rows], 1):
        for column, value in enumerate(record, 1):
            value = _plain_tabular_cell(value)
            if len(value) > 32767:
                _fail("A saved value is too long for an Excel cell. Use CSV or PDF.")
            cell = sheet.cell(index, column)
            cell.value = value
            cell.data_type = "s"
            cell.number_format = "@"
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    style_header_row(sheet)
    sheet.freeze_panes = "A2"
    for column, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(column)].width = width


def xlsx_bytes(orders):
    book = Workbook()
    try:
        first = book.active
        first.title = "Orders"
        _sheet(first, HEADERS, [columns(o) for o in orders], [18, 16, 16, 36, 30, 30, 14, 16, 16, 16])
        detail_rows = []
        for order in orders:
            head = [order["number"], order["type"]]
            if order["details"] is None:
                detail_rows.append(head + ["Order", "", "Details", "Unavailable"])
                continue
            for section in order["details"]:
                detail_rows += [head + [section["title"], "", label, value] for label, value in section["fields"]]
                for number, row in enumerate(section["rows"], 1):
                    detail_rows += [head + [section["title"], str(number), name, value]
                                    for name, value in zip(section["columns"], row)]
        _sheet(book.create_sheet("Details"), ["Order ID", "Order type", "Section", "Line", "Field", "Value"],
               detail_rows, [18, 16, 30, 8, 24, 60])
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. Use CSV.")
    finally:
        book.close()


def pdf_bytes(orders):
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = (set(pdfmetrics.getFont(FONT).face.charToGlyph)
                 & set(pdfmetrics.getFont(FONT + "Bold").face.charToGlyph))
    body = ParagraphStyle("body", fontName=FONT, fontSize=8, leading=11, splitLongWords=True)
    bold = ParagraphStyle("bold", parent=body, fontName=FONT + "Bold")
    title = ParagraphStyle("title", parent=bold, fontSize=10, leading=14, spaceBefore=10,
                           spaceAfter=4, keepWithNext=True)
    section_style = ParagraphStyle("section", parent=bold, spaceBefore=4, keepWithNext=True)
    accent = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")
    header = ParagraphStyle("header", parent=bold, textColor=colors.white)

    def paragraph(value, style=body):
        value = str(value).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
        # Never substitute or drop a glyph in a published file.
        if any(char != "\n" and (ord(char) < 32 or ord(char) not in supported) for char in value):
            _fail("A saved value contains a character the PDF cannot show. Use XLSX or CSV.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title="Order Details", author="")
    width = landscape(A4)[0] - 72
    story = [paragraph("Order Details", ParagraphStyle("heading", parent=bold, fontSize=14, leading=18))]
    for order in orders:
        values = columns(order)
        story.append(paragraph(f"{values[0]} · {values[1]} · {values[2]} · {values[6]}", title))
        story += [paragraph(f"{label}: {values[index]}") for index, label in enumerate(HEADERS) if index in (3, 4, 5)]
        story.append(paragraph("   ".join(f"{HEADERS[i]}: {values[i]}" for i in (7, 8, 9)), bold))
        if order["details"] is None:
            story.append(paragraph("Details: Unavailable"))
            continue
        for section in order["details"]:
            story.append(paragraph(section["title"], section_style))
            story += [paragraph(f"{label}: {value}") for label, value in section["fields"]]
            if section["rows"]:
                count = len(section["columns"])
                # The first column carries names and gets twice the width.
                unit = width / (count + 1)
                table = LongTable(
                    [[paragraph(v, header) for v in section["columns"]],
                     *[[paragraph(v) for v in row] for row in section["rows"]]],
                    colWidths=[unit * 2, *[unit] * (count - 1)], repeatRows=1, hAlign="LEFT")
                table.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
                story += [Spacer(1, 3), table]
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
