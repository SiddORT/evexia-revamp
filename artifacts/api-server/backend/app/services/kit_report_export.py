"""KIT Report files. Each is built completely in memory or not at all."""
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
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, TableStyle
from reportlab.platypus.doctemplate import LayoutError

from app.services.export_presentation import (
    EXPORT_THEMES, _plain_tabular_cell, calendar, current_preferences, resolve_export_theme,
)
from app.services.immunotherapy import ImmError
from app.services.order_details_export import FONT, _sheet

HEADERS = ["Sr No.", "Order ID", "Order date", "Order for", "Kit", "Volume", "Quantity", "Lancets",
           "Applicators", "Tray", "Order amount (INR)", "MR name", "MR ID", "Doctor name", "Doctor ID",
           "City", "State", "Order status", "Payment status", "Paid (INR)", "Credited (INR)",
           "Balance (INR)"]
PAYMENT_HEADERS = ["Payment date", "Amount (INR)", "Mode", "Reference", "Verification"]


def _fail(message):
    raise ImmError(message, 422, "kit_report_export")


def _text(value):
    return "—" if value is None or value == "" else str(value)


def _date(value):
    preferences = current_preferences.get()
    return calendar(value, preferences) if preferences else value


def _person(value):
    if not value:
        return ["Unavailable", "Unavailable"]
    return [_text(value["name"]), _text(value["code"])]


def _values(number, order):
    return [str(number), order["number"], _date(order["date"]), order["orderFor"],
            *[_text(order[k]) for k in ("product", "volume", "quantity", "lancets", "applicators",
                                        "tray", "amount")],
            *_person(order["mr"]), *_person(order["doctor"]),
            _text(order["city"]), _text(order["state"]), order["status"], order["paymentStatus"],
            *[_text(order[k]) for k in ("paid", "credited", "balance")]]


def _payments(order):
    """None is unreadable history; an empty list is no saved payment."""
    if order["payments"] is None:
        return None
    return [[_date(p["date"]), p["amount"], _text(p["mode"]), _text(p["reference"]), p["verification"]]
            for p in order["payments"]]


def _payments_text(order, separator):
    rows = _payments(order)
    if rows is None:
        return "Unavailable"
    return separator.join(", ".join(f"{name}: {value}" for name, value in zip(PAYMENT_HEADERS, row))
                          for row in rows) or "—"


def csv_bytes(orders):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(HEADERS + ["Payments"])
    for number, order in enumerate(orders, 1):
        writer.writerow([_plain_tabular_cell(v) for v in
                         _values(number, order) + [_payments_text(order, "; ")]])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(orders):
    book = Workbook()
    try:
        first = book.active
        first.title = "KIT Report"
        _sheet(first, HEADERS, [_values(n, o) for n, o in enumerate(orders, 1)],
               [8, 18, 14, 10, 12, 10, 10, 10, 12, 8, 18, 24, 14, 24, 14, 18, 18, 14, 16, 16, 16, 16])
        rows = []
        for order in orders:
            found = _payments(order)
            if found is None:
                rows.append([order["number"], *["Unavailable"] * len(PAYMENT_HEADERS)])
            else:
                rows += [[order["number"], *row] for row in found]
        _sheet(book.create_sheet("Payments"), ["Order ID", *PAYMENT_HEADERS], rows, [18, 16, 16, 16, 30, 16])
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
    body = ParagraphStyle("body", fontName=FONT, fontSize=7, leading=9.5, splitLongWords=True)
    header = ParagraphStyle("header", parent=body, fontName=FONT + "Bold", textColor=colors.white)
    heading = ParagraphStyle("heading", parent=body, fontName=FONT + "Bold", fontSize=14, leading=18,
                             spaceAfter=8)
    accent = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")

    def paragraph(value, style=body):
        value = str(value).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
        # Never substitute or drop a glyph in a published file.
        if any(char != "\n" and (ord(char) < 32 or ord(char) not in supported) for char in value):
            _fail("A saved value contains a character the PDF cannot show. Use XLSX or CSV.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    def lines(values, *indexes):
        return paragraph("\n".join(f"{HEADERS[i]}: {values[i]}" for i in indexes))

    titles = ["Sr No.", "Order Details", "KIT Details", "MR Details", "Doctor Details", "Order Status",
              "Payment Status", "Payment Details"]
    table_rows = [[paragraph(title, header) for title in titles]]
    for number, order in enumerate(orders, 1):
        values = _values(number, order)
        money = "\n".join(f"{HEADERS[i]}: {values[i]}" for i in (19, 20, 21))
        table_rows.append([
            paragraph(values[0]), lines(values, 1, 2, 3), lines(values, 4, 5, 6, 7, 8, 9, 10),
            lines(values, 11, 12), lines(values, 13, 14, 15, 16), paragraph(values[17]),
            paragraph(values[18]), paragraph(f"{money}\n\n{_payments_text(order, chr(10) * 2)}")])

    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=24, rightMargin=24,
                                 topMargin=24, bottomMargin=24, title="KIT Report", author="")
    table = LongTable(table_rows, colWidths=[28, 108, 112, 90, 108, 62, 62, 212], repeatRows=1,
                      splitInRow=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
    try:
        document.build([paragraph("KIT Report", heading), table])
    except LayoutError:
        _fail("A saved value is too large for a PDF page. Use XLSX or CSV.")
    return output.getvalue()


BUILDERS = {
    "csv": (csv_bytes, "text/csv; charset=utf-8"),
    "xlsx": (xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    "pdf": (pdf_bytes, "application/pdf"),
}
