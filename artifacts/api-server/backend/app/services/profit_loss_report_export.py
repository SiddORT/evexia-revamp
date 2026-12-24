"""Profit & Loss Report files, in the report export style. Complete or not at all."""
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
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, TableStyle
from reportlab.platypus.doctemplate import LayoutError

from app.services.export_presentation import (
    EXPORT_THEMES, _plain_tabular_cell, calendar, current_preferences, resolve_export_theme, style_header_row,
)
from app.services.immunotherapy import ImmError
from app.services.order_details_export import FONT, _sheet

HEADERS = ["Sr. No.", "Order ID", "Order date", "Order value (INR)", "Doctor", "Doctor contact", "Dosage",
           "Boxes", "MR", "MR contact", "Patient", "Patient contact", "Order status", "Payment status",
           "Sale (INR)", "Purchase (INR)", "Profit/Loss (INR)"]
WIDTHS = [8, 16, 16, 18, 26, 18, 12, 8, 26, 18, 26, 18, 14, 16, 16, 16, 18]
# Relative PDF column widths, and the columns holding amounts.
PDF_WIDTHS = [26, 62, 58, 62, 72, 68, 44, 32, 72, 68, 72, 68, 52, 50, 60, 60, 60]
AMOUNTS = (3, 14, 15, 16)


def _fail(message):
    raise ImmError(message, 422, "profit_loss_report_export")


def columns(number, order):
    preferences = current_preferences.get()
    date = calendar(order["date"], preferences) if preferences else order["date"]
    person = []
    for key in ("doctor", "mr", "patient"):
        value = order[key]
        person.append([value["name"] or "—", value["phone"] or "—"] if value else ["Unavailable", "Unavailable"])
    doctor, mr, patient = person
    return [str(number), order["number"], date, order["orderValue"], *doctor, order["dosage"],
            "Unavailable" if order["boxes"] is None else str(order["boxes"]), *mr, *patient,
            order["status"], order["paymentStatus"], order["sale"], order["purchase"], order["profit"]]


def totals(summary):
    count = lambda value: "Unavailable" if value is None else str(value)
    return [["Orders", count(summary["orderCount"])], ["Total Sale (INR)", summary["sale"]],
            ["Total Purchase (INR)", summary["purchase"]], ["Total Profit (INR)", summary["profit"]],
            ["Orders left out of totals", count(summary["excluded"])]]


def _rows(orders):
    return [columns(number, order) for number, order in enumerate(orders, 1)]


def csv_bytes(orders, summary, filters):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    for record in [HEADERS, *_rows(orders), [], *totals(summary)]:
        writer.writerow([_plain_tabular_cell(v) for v in record])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(orders, summary, filters):
    book = Workbook()
    try:
        first = book.active
        first.title = "Profit and Loss"
        _sheet(first, HEADERS, _rows(orders), WIDTHS)
        second = book.create_sheet("Summary")
        for index, record in enumerate([["Total", "Value"], *totals(summary)], 1):
            for column, value in enumerate(record, 1):
                cell = second.cell(index, column)
                cell.value = _plain_tabular_cell(value)
                cell.data_type = "s"
                cell.number_format = "@"
                cell.alignment = Alignment(wrap_text=True, vertical="top")
        style_header_row(second)
        for column, width in enumerate((30, 22), 1):
            second.column_dimensions[get_column_letter(column)].width = width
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


def pdf_bytes(orders, summary, filters):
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

    scale = (landscape(A3)[0] - 72) / sum(PDF_WIDTHS)
    rows = [[paragraph(v, number if i in AMOUNTS else body) for i, v in enumerate(record)]
            for record in _rows(orders)]
    table = LongTable([[paragraph(v, header) for v in HEADERS], *rows],
                      colWidths=[width * scale for width in PDF_WIDTHS], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))

    story = [paragraph("Profit & Loss Report", ParagraphStyle("heading", parent=bold, fontSize=14, leading=18,
                                                              spaceAfter=8))]
    period = [f"{label}: {_date(filters[key])}" for label, key in (("From", "date_from"), ("To", "date_to"))
              if filters.get(key)]
    if period:
        story.append(paragraph("   ".join(period)))
    story += [paragraph("   ".join(f"{label}: {value}" for label, value in totals(summary)), bold),
              Spacer(1, 8), table]
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A3), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title="Profit & Loss Report", author="")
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
