"""Reference artwork plus measured saved text. Three vials per SUB, never fillers."""
import io
from copy import copy
from pathlib import Path
from html import escape
from pypdf import PageObject, PdfReader, PdfWriter, Transformation
from pypdf.generic import RectangleObject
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
# PDF top-left points. Preserve each complete three-vial group's physical size.
SOURCE_SLOTS = ((0, 0), (365.754, 0), (0, 78))
SLOTS = ((0, 0), (0, 78), (0, 156))
TEXT_TOP_OFFSETS = (0, -2.25, 0)
LABEL_WIDTH = 365.754
LABEL_HEIGHT = 78
GROUP_HEIGHT = 3 * LABEL_HEIGHT
GROUP_GAP = 6
GROUP_PITCH = GROUP_HEIGHT + GROUP_GAP
GROUPS_PER_PAGE = int((SHEET[1] + GROUP_GAP) // GROUP_PITCH)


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
    def draw_group(card, group_top):
        def text(value, x, top, width, height, *, size=4.5, minimum=3.5, center=False):
            # Fit without truncation/ellipsis. Refuse unrepresentable content.
            while size >= minimum:
                style = ParagraphStyle("bottle", fontName=FONT, fontSize=size,
                                       leading=size * 1.15, alignment=1 if center else 0,
                                       splitLongWords=True)
                item = Paragraph(escape(value).replace("\n", "<br/>"), style)
                _, measured = item.wrap(width, 10000)
                if measured <= height:
                    item.drawOn(pdf, x, SHEET[1] - group_top - top - measured)
                    return
                size = round(size - .25, 2)
            raise LabelRenderingError("Saved bottle-label text exceeds the reference panel. No allergens or metadata were clipped; review the saved content before retrying.")

        for index, (dx, dy) in enumerate(SLOTS):
            # Keep the green panel's original text-to-artwork alignment.
            dy += TEXT_TOP_OFFSETS[index]
            text("Aqueous Extract " + card["extractMl"] + " ml",
                 45 + dx, 20 + dy, 119, 9, size=5.1, center=True)
            text("\n".join(item["name"] for item in card["allergens"]),
                 45 + dx, 31 + dy, 119, 22, center=True)
            text(data["batch"], 328 + dx, 22 + dy, 30, 13, size=3.5, minimum=3.5)
            text(data["number"], 318 + dx, 65 + dy, 40, 8, size=4, minimum=3.5)
            # Manufacture/expiry fields stay genuinely blank. No browser clock,
            # order placement date or ingredient expiry enters these panels.

    for start in range(0, len(data["cards"]), GROUPS_PER_PAGE):
        for index, card in enumerate(data["cards"][start:start + GROUPS_PER_PAGE]):
            draw_group(card, index * GROUP_PITCH)
        pdf.showPage()
    pdf.save()
    overlay.seek(0)
    template = PdfReader(static)
    variables = PdfReader(overlay)
    writer = PdfWriter()
    artworks = []
    for source_x, source_top in SOURCE_SLOTS:
        artwork = copy(template.pages[0])
        # Isolate each original panel before placing it vertically. Only
        # translation is applied: no stretching, scaling or artwork redesign.
        artwork.cropbox = RectangleObject((
            source_x, SHEET[1] - source_top - LABEL_HEIGHT,
            source_x + LABEL_WIDTH, SHEET[1] - source_top,
        ))
        artworks.append(artwork)
    for page_index, variable_page in enumerate(variables.pages):
        # A fresh detached page avoids mutating shared template content/resources.
        # Reuse source readers so fonts/logos are embedded once, not once per SUB.
        page = PageObject.create_blank_page(width=SHEET[0], height=SHEET[1])
        group_count = min(GROUPS_PER_PAGE, len(data["cards"]) - page_index * GROUPS_PER_PAGE)
        for group_index in range(group_count):
            for artwork, (source_x, source_top), (target_x, target_top) in zip(
                artworks, SOURCE_SLOTS, SLOTS
            ):
                page.merge_transformed_page(
                    artwork, Transformation().translate(
                        tx=target_x - source_x,
                        ty=source_top - group_index * GROUP_PITCH - target_top,
                    )
                )
        page.merge_page(variable_page)
        writer.add_page(page)
    writer.add_metadata({"/Title": "Aller'gone bottle labels", "/Author": "EVEXIA"})
    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output
