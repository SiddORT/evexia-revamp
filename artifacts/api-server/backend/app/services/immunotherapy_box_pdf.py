"""Structured EVEXIA reference, one complete bordered card per saved SUB."""
import io
from pathlib import Path
from html import escape
from datetime import date
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import reportlab
from app.services.immunotherapy_box_labels import DOSES, preparation_error

FONT = "EvexiaBoxVera"


class LabelRenderingError(ValueError):
    pass


def paragraph(text, width, *, size=7.2, bold=False, center=False):
    style = ParagraphStyle("box", fontName=FONT + ("Bold" if bold else ""),
                           fontSize=size, leading=size * 1.22, alignment=1 if center else 0,
                           splitLongWords=True, spaceAfter=0, spaceBefore=0)
    value = Paragraph(escape(str(text)).replace("\n", "<br/>"), style)
    _, height = value.wrap(width, 10000)
    return value, height


def render(data):
    error = preparation_error(data)
    if error:
        raise LabelRenderingError(error)
    # Package fonts are bundled with the renderer, not machine/browser settings.
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = pdfmetrics.getFont(FONT).face.charToGlyph
    def check(value):
        if isinstance(value, dict):
            for child in value.values():
                check(child)
        elif isinstance(value, list):
            for child in value:
                check(child)
        elif isinstance(value, str) and any(ord(char) not in supported for char in value if not char.isspace()):
            raise LabelRenderingError("A saved character is unsupported by the box-label font; no incomplete PDF was published.")
    check(data)
    logo = Path(__file__).resolve().parents[1] / "assets/evexia-logo.png"
    output = io.BytesIO()
    pdf = Canvas(output, pagesize=A4, pageCompression=1)
    pdf.setTitle("EVEXIA box labels")
    pdf.setAuthor("EVEXIA")
    page_height = A4[1]
    # Reference: ~358pt card width on A4, three vertically stacked cards.
    width, x, top, gap = 358, 18, 13, 30
    y = page_height - top

    def draw(p, left, upper, w):
        item, height = p if isinstance(p, tuple) else paragraph(p, w)
        item.drawOn(pdf, left, upper - height)
        return height

    def continued_card(card, ordinal):
        """One logical card with open vertical edges across continuation sheets.

        Box No. is emitted once, never repeated as another apparent box. Legal
        long saved content is split into measured paragraphs, not shrunk, omitted
        or rejected because an individual suborder exceeds one physical sheet.
        """
        nonlocal y
        if y != page_height - top:
            pdf.showPage()
        card_top = page_height - top
        cursor = card_top - 8
        pdf.setLineWidth(1)
        pdf.line(x, card_top, x + width, card_top)

        def next_sheet():
            nonlocal cursor, card_top
            pdf.line(x, card_top, x, top)
            pdf.line(x + width, card_top, x + width, top)
            pdf.showPage()
            card_top = page_height - top
            cursor = card_top - 7
            note = paragraph(f"Continuation of saved SUB {card['id']} - order {data['number']}",
                             width - 14, size=7, bold=True)
            cursor -= draw(note, x + 7, cursor, width - 14) + 8

        def flow(text, *, bold=False, size=8):
            nonlocal cursor
            item, _ = paragraph(text, width - 14, size=size, bold=bold)
            remaining = [item]
            while remaining:
                current = remaining.pop(0)
                _, measured = current.wrap(width - 14, 10000)
                available = cursor - top - 26
                if measured <= available:
                    current.drawOn(pdf, x + 7, cursor - measured)
                    cursor -= measured + 4
                    continue
                pieces = current.split(width - 14, max(0, available))
                if not pieces:
                    next_sheet()
                    remaining.insert(0, current)
                    continue
                first, rest = pieces[0], pieces[1:]
                _, measured = first.wrap(width - 14, available)
                first.drawOn(pdf, x + 7, cursor - measured)
                cursor -= measured + 4
                remaining = rest + remaining
                if remaining:
                    next_sheet()

        pdf.drawImage(str(logo), x + 120, cursor - 35, width=116, height=35,
                      preserveAspectRatio=True, mask="auto")
        draw(paragraph("URGENT\nOn Reciept Store\nat 4°C to 8°C", 102, size=7, bold=True),
             x + 7, cursor - 4, 102)
        for arrow_x in (x + 295, x + 312):
            pdf.line(arrow_x, cursor - 24, arrow_x, cursor - 5)
            pdf.line(arrow_x - 4, cursor - 10, arrow_x, cursor - 5)
            pdf.line(arrow_x + 4, cursor - 10, arrow_x, cursor - 5)
        draw(paragraph("CE", 70, size=8, bold=True, center=True), x + 279, cursor - 29, 70)
        cursor -= 45
        flow(DOSES[card["dosage"]], bold=True, size=10)
        flow(f"Box No.{ordinal}", bold=True, size=9)
        flow("SUB: " + card["id"], size=7)
        for caption, value in (("Patient Name", data["patient"]), ("Doctor Name", data["doctor"]),
                               ("Order Date", date.fromisoformat(data["date"]).strftime("%d-%m-%Y")),
                               ("Order Number", data["number"])):
            flow(caption + " - " + value, bold=True)
        flow("ALLERGENS -", bold=True)
        for index, item in enumerate(card["allergens"], 1):
            flow(f"{index}. {item['name']}", bold=True)
        business = data["company"]
        for text in (business["company_name"], business["address"],
                     "E-mail: " + business["email"], "Customer Care No.: " + business["customer_care"],
                     "USE - Ready product Immune therapy from the Allergic Expert with method of Indian FDA"):
            flow(text, size=7)
        bottom = max(top, cursor - 20)
        pdf.line(x, card_top, x, bottom)
        pdf.line(x + width, card_top, x + width, bottom)
        pdf.line(x, bottom + 18, x + width, bottom + 18)
        pdf.line(x, bottom, x + width, bottom)
        draw(paragraph("HANDLE WITH CARE", width - 4, size=8.5, bold=True, center=True),
             x + 2, bottom + 15, width - 4)
        y = bottom - gap

    for ordinal, card in enumerate(data["cards"], 1):
        rows = []
        for caption, value in (
            ("Patient Name", data["patient"]), ("Doctor Name", data["doctor"]),
            ("Order Date", date.fromisoformat(data["date"]).strftime("%d-%m-%Y")),
            ("Order Number", data["number"]),
        ):
            label = paragraph(caption, 61, bold=True)
            content = paragraph("- " + value, 94, bold=True)
            rows.append((label, content, max(label[1], content[1]) + 3))
        allergens = paragraph("\n".join(f"{i}. {item['name']}" for i, item in enumerate(card["allergens"], 1)),
                              91, bold=True)
        company = data["company"]
        business = paragraph("\n".join((company["company_name"], company["address"],
                                       "E-mail: " + company["email"], "Customer Care No.: " + company["customer_care"])),
                             96, size=6.5)
        use = paragraph("USE - Ready product Immune therapy from the Allergic Expert with method of Indian FDA",
                        244, size=7)
        body_height = max(sum(r[2] for r in rows), 13 + allergens[1] + 25)
        footer_height = max(business[1], 24 + use[1])
        height = max(214, 70 + body_height + 7 + footer_height + 24)
        if height > page_height - 2 * top:
            continued_card(card, ordinal)
            continue
        if y - height < top:
            pdf.showPage()
            y = page_height - top
        bottom = y - height
        pdf.setLineWidth(1)
        pdf.rect(x, bottom, width, height)
        draw(paragraph("URGENT", 82, size=10, bold=True, center=True), x + 4, y - 13, 82)
        pdf.rect(x + 4, y - 53, 84, 23)
        draw(paragraph("On Reciept Store\nat 4°C to 8°C", 80, size=6.5, bold=True, center=True),
             x + 6, y - 32, 80)
        pdf.drawImage(str(logo), x + 120, y - 48, width=116, height=35,
                      preserveAspectRatio=True, mask="auto")
        pdf.setFont(FONT, 10)
        pdf.drawString(x + 122, y - 51, "CE")
        for arrow_x in (x + 294, x + 316):
            path = pdf.beginPath()
            path.moveTo(arrow_x, y - 42)
            for dx, dy in ((0, -18), (-5, -18), (3, -9), (11, -18), (6, -18), (6, -42)):
                path.lineTo(arrow_x + dx, y + dy)
            path.close()
            pdf.drawPath(path, stroke=1, fill=0)
        pdf.line(x + 97, y - 54, x + 259, y - 54)
        draw(paragraph(DOSES[card["dosage"]], 160, size=9.5, bold=True, center=True), x + 98, y - 55, 160)
        pdf.line(x + 97, y - 67, x + 259, y - 67)
        cursor = y - 73
        for caption, content, row_height in rows:
            draw(caption, x + 99, cursor, 61)
            draw(content, x + 162, cursor, 94)
            cursor -= row_height
        draw(paragraph("ALLERGENS -", 91, size=6.5, bold=True), x + 264, y - 73, 91)
        draw(allergens, x + 264, y - 86, 91)
        draw(paragraph(f"Box No.{ordinal}", 91, bold=True), x + 269, y - 91 - allergens[1] - 7, 86)
        # Retain the saved identity in selectable document text, independently
        # of the Box No. display ordinal.
        draw(paragraph("SUB: " + card["id"], 247, size=6.5), x + 102, bottom + footer_height + 25, 247)
        footer_top = bottom + footer_height + 18
        draw(business, x + 4, footer_top, 96)
        # Handling symbols, not fabricated batch/manufacture/expiry values.
        sx, sy = x + 104, footer_top - 2
        pdf.rect(sx, sy - 17, 15, 17)
        p = pdf.beginPath()
        p.moveTo(sx, sy)
        p.lineTo(sx + 15, sy)
        p.lineTo(sx, sy - 17)
        p.lineTo(sx + 15, sy - 17)
        p.close()
        pdf.drawPath(p, fill=0)
        pdf.line(x + 139, sy - 17, x + 178, sy - 17)
        # Factory pictogram and blank reference lines from the supplied layout.
        p = pdf.beginPath()
        p.moveTo(x + 194, sy - 17)
        for dx, dy in ((194, -10), (199, -14), (204, -10), (209, -14), (214, -8),
                       (217, -8), (217, 0), (220, 0), (220, -17)):
            p.lineTo(x + dx, sy + dy)
        p.close()
        pdf.drawPath(p, fill=0)
        pdf.line(x + 238, sy - 17, x + 278, sy - 17)
        draw(use, x + 104, footer_top - 24, 244)
        pdf.line(x, bottom + 18, x + width, bottom + 18)
        draw(paragraph("HANDLE WITH CARE", width - 4, size=8.5, bold=True, center=True),
             x + 2, bottom + 15, width - 4)
        y = bottom - gap
    pdf.save()
    output.seek(0)
    return output
