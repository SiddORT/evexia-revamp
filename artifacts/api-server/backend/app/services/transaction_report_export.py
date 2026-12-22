"""Transaction Report files, in the Order Details export style. Complete or not at all."""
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
    EXPORT_THEMES, _plain_tabular_cell, calendar, current_preferences, instant, resolve_export_theme,
)
from app.services.order_details_export import FONT, _fail, _person, _sheet

HEADERS = ["Date", "Type", "Amount (INR)", "Payment mode", "Reference / Credit note no.", "Status",
           "Order ID", "Order date", "Order type", "Order status", "MR", "Patient", "Doctor"]
ALLOCATION_HEADERS = ["Order ID", "Order type", "Amount (INR)"]
ALLOCATIONS = "Other orders in the same batch"


def _value(value, kind="text"):
    if value is None or value == "":
        return "—"
    preferences = current_preferences.get()
    if preferences and value != "Unavailable":
        if kind == "date":
            return calendar(value, preferences)
        if kind == "instant":
            return instant(value, preferences)
    return value


def _people(value):
    if value == "Unavailable":
        return value
    if isinstance(value, list):
        return "; ".join(map(_person, value)) or "—"
    return _person(value) if value else "—"


def columns(row):
    order = row["order"]
    return [_value(row["date"], "date"), row["type"], row["amount"], _value(row["mode"]),
            _value(row["reference"]), row["status"], order["number"], _value(order["date"], "date"),
            order["type"], order["status"], _people(row["mr"]), _people(row["patients"]),
            _people(row["doctor"])]


def _sections(row):
    """The details view's content: (title, fields, column names, table rows)."""
    facts = lambda items: [[f["label"], _value(f["value"], f["kind"])] for f in items]
    title = "Payment" if row["type"] == "Payment" else "Credit note"
    sections = [(title, facts(row["facts"]), [], []), ("Order amounts", facts(row["money"]), [], [])]
    if row["allocations"] is not None:
        rows = row["allocations"]
        sections.append((ALLOCATIONS, [] if rows else [["Allocations", "—"]], ALLOCATION_HEADERS, rows))
    sections += [(s["title"], s["fields"], s["columns"], s["rows"]) for s in row["people"]]
    return sections


def _details_text(row):
    result = []
    for title, fields, names, rows in _sections(row):
        parts = [f"{label}: {value}" for label, value in fields]
        parts += [", ".join(f"{name}: {value}" for name, value in zip(names, record)) for record in rows]
        result.append(f"{title} — " + "; ".join(parts))
    return " | ".join(result)


def csv_bytes(transactions):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(HEADERS + ["Details"])
    for row in transactions:
        writer.writerow([_plain_tabular_cell(v) for v in columns(row) + [_details_text(row)]])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(transactions):
    details = []
    for number, row in enumerate(transactions, 1):
        head = [str(number), row["order"]["number"], row["type"]]
        for title, fields, names, rows in _sections(row):
            details += [head + [title, "", label, value] for label, value in fields]
            for line, record in enumerate(rows, 1):
                details += [head + [title, str(line), name, value] for name, value in zip(names, record)]
    book = Workbook()
    try:
        first = book.active
        first.title = "Transactions"
        # "No." links each transaction to its lines on the Details sheet.
        _sheet(first, ["No.", *HEADERS],
               [[str(n), *columns(row)] for n, row in enumerate(transactions, 1)],
               [8, 16, 14, 18, 18, 28, 14, 18, 16, 16, 14, 30, 36, 30])
        _sheet(book.create_sheet("Details"),
               ["No.", "Order ID", "Type", "Section", "Line", "Field", "Value"],
               details, [8, 18, 14, 30, 8, 24, 60])
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. Use CSV.")
    finally:
        book.close()


def pdf_bytes(transactions):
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

    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title="Transaction Report", author="")
    story = [paragraph("Transaction Report",
                       ParagraphStyle("heading", parent=bold, fontSize=14, leading=18))]
    for row in transactions:
        values = columns(row)
        story.append(paragraph(" · ".join([values[0], values[1], values[6]]), title))
        story.append(paragraph("   ".join(f"{HEADERS[i]}: {values[i]}" for i in (2, 3, 4, 5)), bold))
        story.append(paragraph("   ".join(f"{HEADERS[i]}: {values[i]}" for i in (6, 7, 8, 9))))
        story += [paragraph(f"{HEADERS[i]}: {values[i]}") for i in (10, 11, 12)]
        for name, fields, names, rows in _sections(row):
            story.append(paragraph(name, section_style))
            story += [paragraph(f"{label}: {value}") for label, value in fields]
            if rows:
                unit = width / len(names)
                table = LongTable(
                    [[paragraph(v, header) for v in names], *[[paragraph(v) for v in r] for r in rows]],
                    colWidths=[unit] * len(names), repeatRows=1, hAlign="LEFT")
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
