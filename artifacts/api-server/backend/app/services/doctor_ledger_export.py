"""Doctor Ledger and doctor Outstanding Report files. Complete or not at all."""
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
    EXPORT_THEMES, calendar, current_preferences, resolve_export_theme,
)
from app.services.order_details_export import FONT, _fail, _person, _sheet

LEDGER_HEADERS = ["Sr. No.", "Date", "Particulars", "Debit Amount (INR)", "Credit Amount (INR)",
                  "Due Balance (INR)"]
LEDGER_CARDS = (("Opening Bal (INR)", "opening"), ("Debits (INR)", "debits"), ("Credits (INR)", "credits"),
                ("Due Bal (INR)", "due"), ("Unverified (INR)", "unverified"))
OWING_HEADERS = ["Order ID", "Order date", "Order type", "Age (days)", "Payable (INR)", "Paid (INR)",
                 "Credited (INR)", "Unverified (INR)", "Due (INR)"]
OWING_TOTALS = (("Total Payable (INR)", "total"), ("Total Paid (INR)", "paid"),
                ("Total Credited (INR)", "credited"), ("Total Unverified (INR)", "unverified"),
                ("Total Due (INR)", "due"))


def _date(value):
    preferences = current_preferences.get()
    return calendar(value, preferences) if preferences else value


def _document(data):
    """(title, header fields, column names, rows, column weights)."""
    fields = [["Doctor", _person(data["doctor"])]]
    if data["report"] == "ledger":
        title, headers, cards = "Doctor Ledger Report", LEDGER_HEADERS, LEDGER_CARDS
        fields.append(["Date range", f"{_date(data['dateFrom'])} - {_date(data['dateTo'])}"])
        rows = [[str(number), _date(row["date"]),
                 row["particulars"] + (" (Unverified)" if row["unverified"] else ""),
                 row["debit"] or "—", row["credit"] or "—", row["balance"]]
                for number, row in enumerate(data["rows"], 1)]
        weights = (1, 2, 7, 2.4, 2.4, 2.4)
    else:
        title, headers, cards = "Outstanding Report", OWING_HEADERS, OWING_TOTALS
        fields.append(["As of", _date(data["asOf"])])
        rows = [[row["number"], _date(row["date"]), row["type"], str(row["age"]), row["total"],
                 row["paid"], row["credited"], row["unverified"], row["due"]] for row in data["rows"]]
        weights = (2.2, 1.6, 1.8, 0.9, 1.6, 1.6, 1.6, 1.6, 1.6)
    fields.append(["Order Type", data["orderType"]])
    fields += [[label, data["summary"][key]] for label, key in cards]
    return title, fields, headers, rows, weights


def xlsx_bytes(data, document=_document):
    title, fields, headers, rows, weights = document(data)
    book = Workbook()
    try:
        first = book.active
        first.title = "Summary"
        _sheet(first, ["Report", title], fields, [28, 50])
        _sheet(book.create_sheet("Ledger" if data["report"] == "ledger" else "Orders"), headers, rows,
               [max(10, round(weight * 10)) for weight in weights])
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. No file was created.")
    finally:
        book.close()


def pdf_bytes(data, document=_document):
    title, fields, headers, rows, weights = document(data)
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
            _fail("A saved value contains a character the PDF cannot show. Use Excel.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    output = io.BytesIO()
    pdf = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title=title, author="")
    story = [paragraph(title, ParagraphStyle("heading", parent=bold, fontSize=14, leading=18))]
    story += [paragraph(f"{label}: {value}", bold) for label, value in fields]
    table = LongTable(
        [[paragraph(v, header) for v in headers], *[[paragraph(v) for v in row] for row in rows]],
        colWidths=[width * weight / sum(weights) for weight in weights], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
    story += [Spacer(1, 8), table]
    try:
        pdf.build(story)
    except LayoutError:
        _fail("A saved value is too large for a PDF page. Use Excel.")
    return output.getvalue()


BUILDERS = {
    "xlsx": (xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    "pdf": (pdf_bytes, "application/pdf"),
}
