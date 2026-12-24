"""Excel, CSV and PDF files for the Upcoming Dosage Notifications report."""
import csv
import io
from datetime import datetime
from html import escape
from pathlib import Path
from zoneinfo import ZoneInfo

import reportlab
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, TableStyle

from app.services.export_presentation import (
    EXPORT_THEMES, Preferences, _plain_tabular_cell, build_uniform_xlsx, calendar, current_preferences, resolve_export_theme,
)
from app.services.immunotherapy import ImmError

TITLE = "Upcoming Dosage Notifications"
FONT, BOLD = "EvexiaReportVera", "EvexiaReportVeraBold"
HEADERS = ("Sr. No.", "Patient Name", "Patient Contact", "Order ID", "Order Date", "Last Dosage",
           "MR Name", "MR Contact", "Doctor Name", "Doctor Contact", "Order Status", "Shipping Date",
           "Delivery Date", "Payment Status", "Next Dosage", "Due Date")


def _rows(items):
    preferences = current_preferences.get() or Preferences("dd-mmm-yyyy", "Asia/Kolkata", "12")

    def shipped(value):
        if not value:
            return ""
        local = datetime.fromisoformat(value).astimezone(ZoneInfo(preferences.time_zone))
        return calendar(local.date().isoformat(), preferences)

    return [(
        index, r["patient"]["name"], r["patient"]["phone"], r["orderNumber"],
        calendar(r["orderDate"], preferences), r["dosage"], r["mr"]["name"], r["mr"]["phone"],
        r["doctor"]["name"], r["doctor"]["phone"], r["orderStatus"], shipped(r["shippedAt"]),
        calendar(r["deliveryDate"], preferences), r["paymentStatus"], r["nextDosage"] or "—",
        calendar(r["dueDate"], preferences),
    ) for index, r in enumerate(items, 1)]


def xlsx(items):
    try:
        return build_uniform_xlsx("Upcoming Dosage", HEADERS, _rows(items))
    except ValueError:  # Includes characters Excel cannot store.
        raise ImmError("A saved value cannot be written to Excel. No file was prepared.",
                       422, "dosage_report_export") from None


def csv_bytes(items):
    """Same columns as Excel, with formula-like text neutralised."""
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(HEADERS)
    for row in _rows(items):
        writer.writerow([_plain_tabular_cell(value) for value in row])
    return output.getvalue().encode("utf-8-sig")


def pdf(items):
    fonts = Path(reportlab.__file__).parent / "fonts"
    for name, filename in ((FONT, "Vera.ttf"), (BOLD, "VeraBd.ttf")):
        if name not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont(name, str(fonts / filename)))
    supported = pdfmetrics.getFont(FONT).face.charToGlyph
    body = ParagraphStyle("body", fontName=FONT, fontSize=7.5, leading=10, splitLongWords=True)
    head = ParagraphStyle("head", parent=body, fontName=BOLD, textColor=colors.white)
    title = ParagraphStyle("title", parent=body, fontName=BOLD, fontSize=12, leading=16, spaceAfter=8)

    def cell(*lines, style=body):
        for line in lines:
            if any(ord(char) not in supported for char in line):
                raise ImmError("PDF cannot show a character in the saved data. Use Excel; no file was prepared.",
                               422, "dosage_report_export")
        return Paragraph("<br/>".join(escape(line) for line in lines if line), style)

    table = [[cell(label, style=head) for label in (
        "Sr. No.", "Patient", "Last Dosage Details", "Order Status", "Payment Status", "Next Dosage")]]
    for (index, patient, phone, order, ordered, dose, mr, mr_phone, doctor, doctor_phone,
         status, shipped, delivered, payment, following, due) in _rows(items):
        table.append([
            cell(str(index)), cell(patient, phone),
            cell(f"Order ID: {order}", f"Order date: {ordered}", f"Dosage: {dose}",
                 f"MR: {mr}", mr_phone, f"Doctor: {doctor}", doctor_phone),
            cell(status, f"Shipped: {shipped or '—'}", f"Delivered: {delivered}"),
            cell(payment), cell(following, f"Due: {due}"),
        ])
    color = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")
    grid = LongTable(table, colWidths=(34, 140, 250, 150, 90, 120), repeatRows=1)
    grid.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), color), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), .5, colors.HexColor("#CCCCCC")),
    ]))
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=24, rightMargin=24,
                                 topMargin=24, bottomMargin=24, title=TITLE, author="")
    try:
        document.build([cell(TITLE, style=title), grid])
    except Exception:  # For example a row taller than a page: never release a clipped file.
        raise ImmError("The PDF could not be prepared in full. Use Excel; no file was prepared.",
                       422, "dosage_report_export") from None
    return output.getvalue()


CONVERSION_HEADERS = (
    "Month", "MR", "Due", "Converted in due month", "Converted later",
    "Not converted", "Stopped", "Due-month conversion %", "Overall conversion %",
)


def _conversion_rows(items):
    return [(
        row["month"], row["mrName"], row["due"], row["convertedDueMonth"],
        row["convertedLater"], row["notConverted"], row["stopped"],
        f'{row["dueMonthPercent"]:.1f}%', f'{row["overallPercent"]:.1f}%',
    ) for row in items]


def conversion_xlsx(items):
    """Excel export for complete month/MR conversion summary rows."""
    try:
        return build_uniform_xlsx("Booster Conversions", CONVERSION_HEADERS, _conversion_rows(items))
    except ValueError:
        raise ImmError("A saved value cannot be written to Excel. No file was prepared.",
                       422, "dosage_report_export") from None


def conversion_pdf(items):
    """PDF export keeps all report columns and repeats the header on each page."""
    fonts = Path(reportlab.__file__).parent / "fonts"
    for name, filename in ((FONT, "Vera.ttf"), (BOLD, "VeraBd.ttf")):
        if name not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont(name, str(fonts / filename)))
    supported = pdfmetrics.getFont(FONT).face.charToGlyph
    body = ParagraphStyle("conversion-body", fontName=FONT, fontSize=7, leading=9, splitLongWords=True)
    head = ParagraphStyle("conversion-head", parent=body, fontName=BOLD, textColor=colors.white)
    title = ParagraphStyle("conversion-title", parent=body, fontName=BOLD, fontSize=12, leading=16, spaceAfter=8)

    def cell(value, style=body):
        text = str(value or "")
        if any(ord(char) not in supported for char in text):
            raise ImmError("PDF cannot show a character in saved data. Use Excel; no file was prepared.",
                           422, "dosage_report_export")
        return Paragraph(escape(text), style)

    rows = [[cell(value, head) for value in CONVERSION_HEADERS]]
    rows.extend([[cell(value) for value in row] for row in _conversion_rows(items)])
    grid = LongTable(rows, colWidths=(48, 90, 35, 85, 62, 60, 45, 82, 82), repeatRows=1)
    color = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")
    grid.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), color), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), .5, colors.HexColor("#CCCCCC")),
    ]))
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=20, rightMargin=20,
                                 topMargin=24, bottomMargin=24, title="Booster Conversions", author="")
    try:
        document.build([cell("Booster Conversion Report", title), grid])
    except ImmError:
        raise
    except Exception:
        raise ImmError("The PDF could not be prepared in full. Use Excel; no file was prepared.",
                       422, "dosage_report_export") from None
    return output.getvalue()
