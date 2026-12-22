"""Doctors Report files, in the report export style. Complete or not at all."""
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
from reportlab.lib.pagesizes import A3, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, TableStyle
from reportlab.platypus.doctemplate import LayoutError

from app.services.export_presentation import (
    EXPORT_THEMES, _plain_tabular_cell, calendar, current_preferences, resolve_export_theme, style_header_cells,
)
from app.services.immunotherapy import ImmError
from app.services.order_details_export import FONT, _person

TYPES = (("IT", "Immunotherapy"), ("Kit", "KIT"), ("SPT", "SPT"), ("Lupin", "Lupin"), ("total", "Total"))
GROUPS = (("counts", "Order count"), ("revenue", "Revenue (INR)"))
NAMES = ["Doctor", "MR"]
# Two header rows (group, then column) for XLSX and PDF. CSV joins them into one.
TOP = NAMES + [title if index == 0 else "" for _, title in GROUPS for index in range(len(TYPES))]
SUB = ["", ""] + [label for _ in GROUPS for _, label in TYPES]
HEADERS = NAMES + [f"{title} - {label}" for _, title in GROUPS for _, label in TYPES]
# Zero-based first and last column of each group.
SPANS = [(len(NAMES) + i * len(TYPES), len(NAMES) + (i + 1) * len(TYPES) - 1) for i in range(len(GROUPS))]


def _fail(message):
    raise ImmError(message, 422, "doctors_report_export")


def columns(doctor):
    return [_person(doctor["doctor"]), _person(doctor["mr"]) if doctor["mr"] else "Unavailable",
            *["—" if doctor[group][key] is None else str(doctor[group][key])
              for group, _ in GROUPS for key, _ in TYPES]]


def csv_bytes(doctors, filters):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(HEADERS)
    for doctor in doctors:
        writer.writerow([_plain_tabular_cell(v) for v in columns(doctor)])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(doctors, filters):
    book = Workbook()
    try:
        sheet = book.active
        sheet.title = "Doctors"
        for index, record in enumerate([TOP, SUB, *[columns(d) for d in doctors]], 1):
            for column, value in enumerate(record, 1):
                value = _plain_tabular_cell(value)
                if len(value) > 32767:
                    _fail("A saved value is too long for an Excel cell. Use CSV or PDF.")
                cell = sheet.cell(index, column)
                cell.value = value
                cell.data_type = "s"
                cell.number_format = "@"
                cell.alignment = Alignment(wrap_text=True, vertical="top")
        for row in (1, 2):
            style_header_cells(sheet[row])
        for column in range(1, len(NAMES) + 1):
            sheet.merge_cells(start_row=1, start_column=column, end_row=2, end_column=column)
        for first, last in SPANS:
            sheet.merge_cells(start_row=1, start_column=first + 1, end_row=1, end_column=last + 1)
        sheet.freeze_panes = "C3"
        for column in range(1, len(HEADERS) + 1):
            sheet.column_dimensions[get_column_letter(column)].width = 32 if column <= len(NAMES) else 18
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. Use CSV.")
    finally:
        book.close()


def _date(value):
    preferences = current_preferences.get()
    return calendar(value.isoformat(), preferences) if preferences else value.isoformat()


def pdf_bytes(doctors, filters):
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = (set(pdfmetrics.getFont(FONT).face.charToGlyph)
                 & set(pdfmetrics.getFont(FONT + "Bold").face.charToGlyph))
    body = ParagraphStyle("body", fontName=FONT, fontSize=8, leading=11, splitLongWords=True)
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

    # A3 landscape leaves room for every heading and amount across all columns.
    name_width = 112
    unit = (landscape(A3)[0] - 72 - name_width * len(NAMES)) / (len(HEADERS) - len(NAMES))
    rows = [[paragraph(v, body if i < len(NAMES) else number) for i, v in enumerate(columns(d))]
            for d in doctors]
    table = LongTable(
        [[paragraph(v, header) for v in TOP], [paragraph(v, header) for v in SUB], *rows],
        colWidths=[name_width] * len(NAMES) + [unit] * (len(HEADERS) - len(NAMES)),
        repeatRows=2, hAlign="LEFT")
    table.setStyle(TableStyle([
        *[("SPAN", (column, 0), (column, 1)) for column in range(len(NAMES))],
        *[("SPAN", (first, 0), (last, 0)) for first, last in SPANS],
        ("BACKGROUND", (0, 0), (-1, 1), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))

    story = [paragraph("Doctors Report", ParagraphStyle("heading", parent=bold, fontSize=14, leading=18,
                                                        spaceAfter=8))]
    period = [f"{label}: {_date(filters[key])}" for label, key in (("From", "date_from"), ("To", "date_to"))
              if filters.get(key)]
    if period:
        story.append(paragraph("   ".join(period), ParagraphStyle("period", parent=body, spaceAfter=8)))
    story.append(table)
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A3), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title="Doctors Report", author="")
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
