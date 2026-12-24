"""MR Mini Dashboard PDF, in the Reports export style: the screen's cards and figures."""
import io
from html import escape
from pathlib import Path

import reportlab
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.platypus.doctemplate import LayoutError

from app.services.export_presentation import (
    EXPORT_THEMES, calendar, current_preferences, resolve_export_theme,
)
from app.services.order_details_export import FONT, _fail


def rupees(value, empty="Unavailable"):
    """Indian digit grouping, matching the screen. The PDF font has no rupee glyph."""
    if value is None:
        return empty
    sign = "-" if value.startswith("-") else ""
    whole, fraction = value.lstrip("-").split(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return f"{sign}INR {','.join([*groups, tail])}.{fraction}"


def count(value):
    return "Unavailable" if value is None else rupees(f"{value}.00")[4:-3]


def _date(value):
    preferences = current_preferences.get()
    return calendar(value, preferences) if preferences else value


def card_rows(data):
    """(label, figure) cards in the screen's order, one list per row."""
    cards, quarters, annual = data["cards"], data["quarters"], data["annual"]
    year = data["year"]
    return [
        [(label, rupees(cards[key])) for key, label in (
            ("totalSales", "Total Sales"), ("grossSales", "Gross Sales"),
            ("actualSales", "Actual Sales"), ("dueAmount", "Due Amount"))],
        [("Total Orders", count(cards["totalOrders"])), ("Total Patients", count(cards["totalPatients"])),
         ("Total Doctors", count(cards["totalDoctors"]))],
        [(f"{q['key'].upper()} Target", rupees(q["target"], "No target")) for q in quarters],
        [(f"{q['key'].upper()} Achieved Target", rupees(q["achieved"])) for q in quarters],
        [("Sales Target", rupees(annual["target"], "No target")), ("Achieved", rupees(annual["achieved"])),
         ("Financial year", f"{year}-{year + 1}")],
    ]


def pdf_bytes(data, labels):
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = (set(pdfmetrics.getFont(FONT).face.charToGlyph)
                 & set(pdfmetrics.getFont(FONT + "Bold").face.charToGlyph))
    body = ParagraphStyle("body", fontName=FONT, fontSize=9, leading=13, splitLongWords=True)
    bold = ParagraphStyle("bold", parent=body, fontName=FONT + "Bold")
    figure = ParagraphStyle("figure", parent=bold, fontSize=13, leading=18)
    accent = colors.HexColor(f"#{EXPORT_THEMES[resolve_export_theme()]}")
    width = landscape(A4)[0] - 72

    def paragraph(value, style=body):
        value = " ".join(str(value).split())
        # Never substitute or drop a glyph in a published file.
        if any(ord(char) not in supported for char in value):
            _fail("A saved name contains a character the PDF cannot show.")
        return Paragraph(escape(value), style)

    year = data["year"]
    story = [paragraph("MR Mini Dashboard", ParagraphStyle("heading", parent=bold, fontSize=14, leading=18))]
    story += [paragraph(f"{label}: {value}") for label, value in (
        ("Financial year", f"{year}-{year + 1} ({_date(data['dateFrom'])} to {_date(data['dateTo'])})"),
        ("Zone", labels["zone"]), ("HQ", labels["hq"]), ("Area", labels["area"]), ("MR", labels["mr"]))]
    for row in card_rows(data):
        table = Table([[[paragraph(label), paragraph(value, figure)] for label, value in row]],
                      colWidths=[width / len(row)] * len(row))
        table.setStyle(TableStyle([
            ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#BBBBBB")),
            ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#BBBBBB")),
            ("LINEABOVE", (0, 0), (-1, 0), 2.5, accent), ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
        story += [Spacer(1, 10), table]

    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=landscape(A4), leftMargin=30, rightMargin=30,
                                 topMargin=30, bottomMargin=30, title="MR Mini Dashboard", author="")
    try:
        document.build(story)
    except LayoutError:
        _fail("A saved value is too large for a PDF page.")
    return output.getvalue()
