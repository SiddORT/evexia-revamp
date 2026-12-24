"""GST Report files, in the report export style. Complete or not at all."""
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
    EXPORT_THEMES, MONTHS, _plain_tabular_cell, calendar, current_preferences, resolve_export_theme,
)
from app.services.immunotherapy import ImmError
from app.services.order_details_export import FONT, _sheet

COMPONENTS = (("cgst", "CGST"), ("sgst", "SGST"), ("utgst", "UTGST"), ("igst", "IGST"))


def _fail(message):
    raise ImmError(message, 422, "gst_report_export")


def date_text(value):
    preferences = current_preferences.get()
    return calendar(value, preferences) if preferences else value


def _month(value):
    year, month = value.split("-")
    return f"{MONTHS[int(month) - 1]} {year}"


def _count(value):
    return "Unavailable" if value is None else str(value)


def _person(value):
    if not value:
        return "Unavailable"
    name, code = value["name"] or "—", value["code"]
    return f"{name} ({code})" if code else name


def _label(text, incomplete):
    """A total that leaves orders out is never presented as complete."""
    return f"{text} (INR, incomplete)" if incomplete else f"{text} (INR)"


def sales_document(orders, summary, monthly, filters):
    incomplete = bool(summary["missing"])
    return dict(
        title="Sales GST", filters=filters,
        cards=[("Orders", _count(summary["orderCount"])),
               (_label("Taxable amount", incomplete), summary["taxable"]),
               (_label("GST amount", incomplete), summary["gst"]),
               (_label("Order total", incomplete), summary["total"]),
               ("Orders without saved GST", _count(summary["missing"]))],
        monthly=(["Month", "Order type", "Orders", "Taxable amount (INR)", "GST amount (INR)",
                  "Orders without saved GST"],
                 [[_month(m["month"]), m["type"], _count(m["orderCount"]), m["taxable"], m["gst"],
                   _count(m["missing"])] for m in monthly]),
        headers=["Sr No.", "Order date", "Order ID", "Invoice number", "IRN", "Type", "Doctor or MR billed",
                 "MR", "Status", "Taxable amount (INR)", "GST %", "GST amount (INR)", "Discount (INR)",
                 "Order total (INR)"],
        rows=[[str(number), date_text(o["date"]), o["number"], o["invoice"] or "—", o["irn"] or "—", o["type"],
               _person(o["billed"]), _person(o["mr"]) if o["mr"] or not o["readable"] else "—", o["status"],
               o["taxable"], o["gstRate"], o["gst"], o["discount"], o["total"]]
              for number, o in enumerate(orders, 1)],
        widths=[8, 16, 16, 18, 40, 16, 30, 30, 14, 18, 10, 18, 16, 18],
        pdf_widths=[24, 54, 54, 56, 120, 60, 90, 90, 50, 62, 34, 58, 52, 62], amounts=(9, 10, 11, 12, 13))


def purchase_document(orders, summary, monthly, filters):
    split = bool(summary["missingSplit"])
    return dict(
        title="Purchase GST", filters=filters,
        cards=[("Purchase orders", str(summary["orderCount"])), ("Taxable amount (INR)", summary["taxable"]),
               *[(_label(label, split), summary[key]) for key, label in COMPONENTS],
               ("Total GST (INR)", summary["gst"]), ("Order total (INR)", summary["total"])],
        monthly=(["Month", "Purchase orders", "Taxable amount (INR)",
                  *[f"{label} (INR)" for _, label in COMPONENTS], "Total GST (INR)", "Order total (INR)",
                  "Without tax split"],
                 [[_month(m["month"]), str(m["orderCount"]), m["taxable"], *[m[key] for key, _ in COMPONENTS],
                   m["gst"], m["total"], str(m["missingSplit"])] for m in monthly]),
        headers=["Sr No.", "PO date", "PO number", "Vendor", "Vendor GSTIN", "Place of supply", "Location",
                 "Receiving status", "Taxable amount (INR)", *[f"{label} (INR)" for _, label in COMPONENTS],
                 "Total GST (INR)", "Order total (INR)"],
        rows=[[str(number), date_text(o["date"]), o["number"], o["vendor"], o["gstin"] or "Unavailable",
               o["place"] or "Unavailable", o["location"], o["receiving"], o["taxable"],
               *[o[key] for key, _ in COMPONENTS], o["gst"], o["total"]]
              for number, o in enumerate(orders, 1)],
        widths=[8, 16, 16, 30, 20, 26, 26, 18, 18, 16, 16, 16, 16, 18, 18],
        pdf_widths=[24, 54, 58, 90, 82, 68, 76, 52, 62, 52, 52, 52, 52, 58, 62], amounts=tuple(range(8, 15)))


def csv_bytes(document):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    for record in [document["headers"], *document["rows"]]:
        writer.writerow([_plain_tabular_cell(v) for v in record])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(document):
    book = Workbook()
    try:
        first = book.active
        first.title = document["title"]
        _sheet(first, document["headers"], document["rows"], document["widths"])
        _sheet(book.create_sheet("Totals"), ["Filter or total", "Value"],
               [*document["filters"], *document["cards"]], [34, 40])
        headers, rows = document["monthly"]
        _sheet(book.create_sheet("Monthly"), headers, rows, [20] * len(headers))
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. Use CSV.")
    finally:
        book.close()


def pdf_bytes(document):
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

    def table(headers, rows, widths, amounts=()):
        scale = (landscape(A3)[0] - 72) / sum(widths)
        result = LongTable(
            [[paragraph(v, header) for v in headers],
             *[[paragraph(v, number if i in amounts else body) for i, v in enumerate(record)] for record in rows]],
            colWidths=[width * scale for width in widths], repeatRows=1, hAlign="LEFT")
        result.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
        return result

    title = f"GST Report - {document['title']}"
    headers, rows = document["monthly"]
    story = [paragraph(title, ParagraphStyle("heading", parent=bold, fontSize=14, leading=18, spaceAfter=8)),
             paragraph("   ".join(f"{label}: {value}" for label, value in document["filters"])),
             paragraph("   ".join(f"{label}: {value}" for label, value in document["cards"]), bold),
             Spacer(1, 8), table(headers, rows, [1] * len(headers)), Spacer(1, 10),
             table(document["headers"], document["rows"], document["pdf_widths"], document["amounts"])]
    output = io.BytesIO()
    pdf = SimpleDocTemplate(output, pagesize=landscape(A3), leftMargin=30, rightMargin=30,
                            topMargin=30, bottomMargin=30, title=title, author="")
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
