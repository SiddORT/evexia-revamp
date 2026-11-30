"""Reference artwork plus measured saved text. Three vials per SUB, never fillers."""
import io
from pathlib import Path
from html import escape
from pypdf import PageObject, PdfReader, PdfWriter
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
import reportlab
from app.services.immunotherapy_box_pdf import LabelRenderingError
from app.services.immunotherapy_bottle_labels import preparation_error

FONT = "EvexiaBottleVera"
SHEET = (864, 1296)
# PDF top-left points. Preserve the reference's three occupied slots and blanks.
SLOTS = ((0, 0), (365.754, -2.25), (0, 78))


def render(data):
    error = preparation_error(data)
    if error:
        raise LabelRenderingError(error)
    if FONT not in pdfmetrics.getRegisteredFontNames():
        fonts = Path(reportlab.__file__).parent / "fonts"
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
    supported = pdfmetrics.getFont(FONT).face.charToGlyph
    for card in data["cards"]:
        for text in [data["number"], data["batch"], *[item["name"] for item in card["allergens"]]]:
            if any(ord(char) not in supported or (ord(char) < 32 and char not in "\n")
                   for char in text):
                raise LabelRenderingError("Saved bottle-label text contains an unsupported character; no incomplete PDF was published.")
    static = Path(__file__).resolve().parents[1] / "assets/bottle-label-static.pdf"
    overlay = io.BytesIO()
    pdf = Canvas(overlay, pagesize=SHEET, pageCompression=1)
    for card in data["cards"]:
        def text(value, x, top, width, height, *, size=4.5, minimum=3.5, center=False):
            # Fit without truncation/ellipsis. Refuse unrepresentable content.
            while size >= minimum:
                style = ParagraphStyle("bottle", fontName=FONT, fontSize=size,
                                       leading=size * 1.15, alignment=1 if center else 0,
                                       splitLongWords=True)
                item = Paragraph(escape(value).replace("\n", "<br/>"), style)
                _, measured = item.wrap(width, 10000)
                if measured <= height:
                    item.drawOn(pdf, x, SHEET[1] - top - measured)
                    return
                size = round(size - .25, 2)
            raise LabelRenderingError("Saved bottle-label text exceeds the reference panel. No allergens or metadata were clipped; review the saved content before retrying.")

        for dx, dy in SLOTS:
            text("Aqueous Extract " + card["extractMl"] + " ml",
                 45 + dx, 20 + dy, 119, 9, size=5.1, center=True)
            text("\n".join(item["name"] for item in card["allergens"]),
                 45 + dx, 31 + dy, 119, 22, center=True)
            text(data["batch"], 328 + dx, 22 + dy, 30, 13, size=3.5, minimum=3.5)
            text(data["number"], 318 + dx, 65 + dy, 40, 8, size=4, minimum=3.5)
            # Manufacture/expiry fields stay genuinely blank. No browser clock,
            # order placement date or ingredient expiry enters these panels.
        pdf.showPage()
    pdf.save()
    overlay.seek(0)
    template = PdfReader(static)
    variables = PdfReader(overlay)
    writer = PdfWriter()
    for variable_page in variables.pages:
        # A fresh detached page avoids mutating shared template content/resources.
        # Reuse source readers so fonts/logos are embedded once, not once per SUB.
        page = PageObject.create_blank_page(width=SHEET[0], height=SHEET[1])
        page.merge_page(template.pages[0])
        page.merge_page(variable_page)
        writer.add_page(page)
    writer.add_metadata({"/Title": "Aller'gone bottle labels", "/Author": "EVEXIA"})
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output
