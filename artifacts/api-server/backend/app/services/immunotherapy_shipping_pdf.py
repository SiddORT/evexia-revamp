"""Settings reference sheet: one measured upper-left TO/FROM panel per order."""
import io
from html import escape
from pathlib import Path

import reportlab
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph

from app.services.immunotherapy_box_pdf import LabelRenderingError
from app.services.immunotherapy_shipping_address import preparation_error, ADDRESS_FIELDS

FONT = "EvexiaShippingVera"
SHEET = (598.08, 841.92)


def render(data):
    error = preparation_error(data)
    if error:
        raise LabelRenderingError(error)
    if FONT not in pdfmetrics.getRegisteredFontNames():
        fonts = Path(reportlab.__file__).parent / "fonts"
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
    recipient, company = data["recipient"], data["company"]
    top_lines = [
        "TO,", recipient["name"],
        *[recipient["address"].get(key, "") for key in ADDRESS_FIELDS if recipient["address"].get(key)],
        "CONTACT NO :- " + recipient.get("phone", ""),
        "", "FROM,", company["company_name"], company["address"],
    ]
    # Only actual printed text is checked. Optional values are literal blanks.
    checking_lines = ["CHECKED BY", "CONTACT NO :-", "SIGN -"]
    supported = pdfmetrics.getFont(FONT).face.charToGlyph
    for value in [*top_lines, *checking_lines]:
        if any((ord(char) not in supported and char != "\n") or (ord(char) < 32 and char != "\n")
               for char in value):
            raise LabelRenderingError("Saved shipping text contains an unsupported character. Review the saved address or sender; no incomplete PDF was published.")
    # Reference geometry: 61% wide, 3% from left and 1.5% from top.
    x, width, top = SHEET[0] * .03, SHEET[0] * .61, SHEET[1] * .985
    padding, size, leading = 6, 11, 16.5
    style = ParagraphStyle("shipping", fontName=FONT, fontSize=size, leading=leading,
                           splitLongWords=True, spaceBefore=0, spaceAfter=0)

    def measured(lines):
        blocks = []
        for line in lines:
            item = Paragraph(escape(line).replace("\n", "<br/>") if line else "&#160;", style)
            _, height = item.wrap(width - 2 * padding, 10000)
            blocks.append((item, height))
        return blocks

    upper, lower = measured(top_lines), measured(checking_lines)
    upper_height = sum(height for _, height in upper) + 2 * padding
    lower_height = sum(height for _, height in lower) + 2 * padding
    height = upper_height + lower_height
    if height > top - 18:
        raise LabelRenderingError("Saved shipping address or sender exceeds the reference sheet at readable size. Review the saved content; no clipped PDF was published.")
    output = io.BytesIO()
    pdf = Canvas(output, pagesize=SHEET, pageCompression=1)
    pdf.setTitle("Shipping address")
    pdf.setAuthor("")  # No sample company or checking identity in metadata.
    pdf.setLineWidth(1)
    pdf.rect(x, top - height, width, height)
    pdf.line(x, top - upper_height, x + width, top - upper_height)
    for blocks, cursor in ((upper, top - padding), (lower, top - upper_height - padding)):
        for item, block_height in blocks:
            item.drawOn(pdf, x + padding, cursor - block_height)
            cursor -= block_height
    pdf.showPage()
    pdf.save()
    output.seek(0)
    return output
