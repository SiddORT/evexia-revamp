"""Outstanding Payments files, in the Order Details export style. Complete or not at all."""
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
from app.services.order_details_export import FONT, _fail, _person, _sheet

AMOUNT_HEADERS = ["Immunotherapy (INR)", "KIT (INR)", "SPT (INR)", "Unpaid (INR)",
                  "Unverified (INR)", "Total Due (INR)"]
ORDER_HEADERS = ["Order ID", "Order date", "Order type"]
SPLIT_HEADERS = AMOUNT_HEADERS[3:]
TYPES = ("IT", "Kit", "SPT")


def _date(value):
    preferences = current_preferences.get()
    return calendar(value, preferences) if preferences else value


def _split(value):
    return [value["unpaid"], value["unverified"], value["total"]]


def _amounts(group):
    return [*(group["types"][kind] for kind in TYPES), *_split(group)]


def _order(order):
    return [order["number"], _date(order["date"]), order["type"]]


def csv_bytes(mrs):
    """One file; the Level column keeps MR, Doctor and Order amounts apart."""
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(["Level", "MR", "Doctor", *ORDER_HEADERS, *AMOUNT_HEADERS])

    def write(record):
        writer.writerow([_plain_tabular_cell(v) for v in record])

    for mr in mrs:
        write(["MR", _person(mr), "", "", "", "", *_amounts(mr)])
        for doctor in mr["doctors"]:
            write(["Doctor", _person(mr), _person(doctor), "", "", "", *_amounts(doctor)])
            for order in doctor["orders"]:
                # An order's amount sits under its own order type only.
                types = [order["total"] if order["kind"] == kind else "" for kind in TYPES]
                write(["Order", _person(mr), _person(doctor), *_order(order), *types, *_split(order)])
    return output.getvalue().encode("utf-8-sig")


def xlsx_bytes(mrs):
    book = Workbook()
    try:
        first = book.active
        first.title = "MRs"
        _sheet(first, ["MR", *AMOUNT_HEADERS], [[_person(mr), *_amounts(mr)] for mr in mrs],
               [34, 22, 16, 16, 16, 18, 18])
        _sheet(book.create_sheet("Doctors"), ["MR", "Doctor", *AMOUNT_HEADERS],
               [[_person(mr), _person(d), *_amounts(d)] for mr in mrs for d in mr["doctors"]],
               [34, 34, 22, 16, 16, 16, 18, 18])
        _sheet(book.create_sheet("Orders"), ["MR", "Doctor", *ORDER_HEADERS, *SPLIT_HEADERS],
               [[_person(mr), _person(d), *_order(o), *_split(o)]
                for mr in mrs for d in mr["doctors"] for o in d["orders"]],
               [34, 34, 18, 16, 16, 16, 18, 18])
        output = io.BytesIO()
        book.save(output)
        return output.getvalue()
    except IllegalCharacterError:
        _fail("A saved value contains a character Excel cannot hold. Use CSV.")
    finally:
        book.close()


def pdf_bytes(mrs):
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
    section = ParagraphStyle("section", parent=bold, spaceBefore=6, keepWithNext=True)
    header = ParagraphStyle("header", parent=bold, textColor=colors.white)
    accent = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")
    width = landscape(A4)[0] - 72

    def paragraph(value, style=body):
        value = str(value).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
        # Never substitute or drop a glyph in a published file.
        if any(char != "\n" and (ord(char) < 32 or ord(char) not in supported) for char in value):
            _fail("A saved value contains a character the PDF cannot show. Use XLSX or CSV.")
        return Paragraph(escape(value).replace("\n", "<br/>"), style)

    def totals(group):
        return "   ".join(f"{name}: {value}" for name, value in zip(AMOUNT_HEADERS, _amounts(group)))

    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title="Outstanding Payments", author="")
    story = [paragraph("Outstanding Payments", ParagraphStyle("heading", parent=bold, fontSize=14, leading=18))]
    for mr in mrs:
        story += [paragraph(_person(mr), title), paragraph(totals(mr), bold)]
        for doctor in mr["doctors"]:
            story += [paragraph(_person(doctor), section), paragraph(totals(doctor)), Spacer(1, 3)]
            table = LongTable(
                [[paragraph(v, header) for v in [*ORDER_HEADERS, *SPLIT_HEADERS]],
                 *[[paragraph(v) for v in [*_order(o), *_split(o)]] for o in doctor["orders"]]],
                colWidths=[width / 6] * 6, repeatRows=1, hAlign="LEFT")
            table.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#BBBBBB"))]))
            story.append(table)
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
