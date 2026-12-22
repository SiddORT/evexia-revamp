"""MR Report files, in the Order Details export style. Complete or not at all."""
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
from app.services.order_details_export import FONT, _details_text, _fail, _people, _person, _sheet

HEADERS = ["Order ID", "Order date", "Order type", "Status", "MR", "Patient", "Doctor",
           "Gross Total (INR)", "Actual (INR)", "Paid (INR)", "Due (INR)", "Shipping",
           "Credit Notes (INR)"]
TRANSACTION_HEADERS = ["Date", "Amount (INR)", "Mode", "Reference", "Verification"]
CREDIT_HEADERS = ["Number", "Date", "Amount (INR)", "Status"]


def _date(value):
    preferences = current_preferences.get()
    if not value or value == "Unavailable":
        return value or "—"
    return calendar(value, preferences) if preferences else value


def _shipment_fields(shipping):
    pairs = (("Status", "status"), ("Courier", "courier"), ("Tracking ID", "trackingId"),
             ("Shipped date", "shippedDate"), ("Expected delivery", "expectedDeliveryDate"),
             ("Delivery date", "deliveryDate"))
    dated = ("shippedDate", "expectedDeliveryDate", "deliveryDate")
    return [[label, _date(shipping[key]) if key in dated else shipping[key]]
            for label, key in pairs if shipping[key]]


def _shipping_text(value):
    if value is None:
        return "—"
    if value == "Unavailable":
        return value
    return "; ".join(f"{label}: {text}" for label, text in _shipment_fields(value))


def columns(order):
    person = lambda value: _person(value) if value else "Unavailable"
    money = [order[key] or "—" for key in ("gross", "actual", "paid", "due")]
    return [order["number"], _date(order["date"]), order["type"], order["status"],
            person(order["mr"]), _people(order["patients"]), person(order["doctor"]), *money,
            _shipping_text(order["shipping"]), order["creditTotal"]]


def _sections(order):
    """Other details, including shipment, for every format."""
    sections = list(order["details"] or [])
    if order["details"] is None:
        sections.append(dict(title="Order", fields=[["Details", "Unavailable"]], columns=[], rows=[]))
    shipping = order["shipping"]
    fields = (_shipment_fields(shipping) if isinstance(shipping, dict)
              else [["Shipment", _shipping_text(shipping)]])
    sections.append(dict(title="Shipment", fields=fields, columns=[], rows=[]))
    return sections


def _transaction_rows(order):
    if order["transactions"] is None:
        return None
    return [[_date(t["date"]), t["amount"], t["mode"] or "—", t["reference"] or "—",
             t["verification"]] for t in order["transactions"]]


def _credit_rows(order):
    if order["credits"] is None:
        return None
    return [[c["number"], _date(c["date"]), c["amount"], c["status"]] for c in order["credits"]]


def _history_text(headers, rows):
    if rows is None:
        return "Unavailable"
    return " | ".join(", ".join(f"{name}: {value}" for name, value in zip(headers, row))
                      for row in rows) or "—"


def csv_bytes(orders):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(HEADERS + ["Other details", "Payment transactions", "Credit note details"])
    for order in orders:
        record = columns(order) + [
            _details_text(dict(details=_sections(order))),
            _history_text(TRANSACTION_HEADERS, _transaction_rows(order)),
            _history_text(CREDIT_HEADERS, _credit_rows(order))]
        writer.writerow([_plain_tabular_cell(v) for v in record])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(orders):
    details, transactions, credits = [], [], []
    for order in orders:
        head = [order["number"], order["type"]]
        for section in _sections(order):
            details += [head + [section["title"], "", label, value] for label, value in section["fields"]]
            for number, row in enumerate(section["rows"], 1):
                details += [head + [section["title"], str(number), name, value]
                            for name, value in zip(section["columns"], row)]
        for target, rows, width in ((transactions, _transaction_rows(order), len(TRANSACTION_HEADERS)),
                                    (credits, _credit_rows(order), len(CREDIT_HEADERS))):
            if rows is None:
                target.append(head + ["Unavailable"] * width)
            else:
                target += [head + row for row in rows]
    book = Workbook()
    try:
        first = book.active
        first.title = "Orders"
        _sheet(first, HEADERS, [columns(o) for o in orders],
               [18, 16, 16, 14, 30, 36, 30, 18, 16, 16, 16, 50, 18])
        _sheet(book.create_sheet("Details"), ["Order ID", "Order type", "Section", "Line", "Field", "Value"],
               details, [18, 16, 30, 8, 24, 60])
        _sheet(book.create_sheet("Transactions"), ["Order ID", "Order type", *TRANSACTION_HEADERS],
               transactions, [18, 16, 16, 16, 20, 30, 16])
        _sheet(book.create_sheet("Credit Notes"), ["Order ID", "Order type", *CREDIT_HEADERS],
               credits, [18, 16, 24, 16, 16, 14])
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
    header = ParagraphStyle("header", parent=bold, textColor=colors.white)
    accent = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")
    width = landscape(A4)[0] - 72

    def paragraph(value, style=body):
        value = str(value).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
        # Never substitute or drop a glyph in a published file.
        if any(char != "\n" and (ord(char) < 32 or ord(char) not in supported) for char in value):
            _fail("A saved value contains a character the PDF cannot show. Use XLSX or CSV.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    def table(names, rows):
        # The first column carries names or dates and gets twice the width.
        unit = width / (len(names) + 1)
        result = LongTable(
            [[paragraph(v, header) for v in names], *[[paragraph(v) for v in row] for row in rows]],
            colWidths=[unit * 2, *[unit] * (len(names) - 1)], repeatRows=1, hAlign="LEFT")
        result.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
        return [Spacer(1, 3), result]

    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title="MR Report", author="")
    story = [paragraph("MR Report", ParagraphStyle("heading", parent=bold, fontSize=14, leading=18))]
    for order in orders:
        values = columns(order)
        story.append(paragraph(" · ".join(values[:4]), title))
        story += [paragraph(f"{HEADERS[i]}: {values[i]}") for i in (4, 5, 6)]
        story.append(paragraph("   ".join(f"{HEADERS[i]}: {values[i]}" for i in (7, 8, 9, 10, 12)), bold))
        for section in _sections(order):
            story.append(paragraph(section["title"], section_style))
            story += [paragraph(f"{label}: {value}") for label, value in section["fields"]]
            if section["rows"]:
                story += table(section["columns"], section["rows"])
        for name, names, rows in (("Payment transactions", TRANSACTION_HEADERS, _transaction_rows(order)),
                                  ("Credit notes", CREDIT_HEADERS, _credit_rows(order))):
            story.append(paragraph(name, section_style))
            story += table(names, rows) if rows else [paragraph("Unavailable" if rows is None else "—")]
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
