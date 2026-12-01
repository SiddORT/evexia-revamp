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
        # Use the full inner width rather than squeezing identity into the
        # middle column and company details into the narrow left-hand gutter.
        padding, details_width, allergen_width = 10, 208, 116
        details_left, allergen_left = x + padding, x + 232
        rows = []
        for caption, value in (
            ("Patient Name", data["patient"]), ("Doctor Name", data["doctor"]),
            ("Order Date", date.fromisoformat(data["date"]).strftime("%d-%m-%Y")),
            ("Order Number", data["number"]),
        ):
            label = paragraph(caption, 66, size=7.5, bold=True)
            content = paragraph("- " + value, 136, size=7.5, bold=True)
            rows.append((label, content, max(label[1], content[1]) + 3))
        allergens = paragraph("\n".join(f"{i}. {item['name']}" for i, item in enumerate(card["allergens"], 1)),
                               allergen_width, size=7.5, bold=True)
        allergen_heading = paragraph("ALLERGENS -", allergen_width, size=7, bold=True)
        box_number = paragraph(f"Box No.{ordinal}", allergen_width, size=7.5, bold=True)
        suborder = paragraph("SUB: " + card["id"], details_width, size=7)
        company = data["company"]
        business = paragraph("\n".join((company["company_name"], company["address"],
                                       "E-mail: " + company["email"], "Customer Care No.: " + company["customer_care"])),
                              164, size=7)
        use = paragraph("USE - Ready product Immune therapy from the Allergic Expert with method of Indian FDA",
                         158, size=7)
        dosage = paragraph(DOSES[card["dosage"]], width - 2 * padding, size=9.5, bold=True, center=True)
        dosage_height = max(18, dosage[1] + 6)
        body_height = max(sum(r[2] for r in rows) + 8 + suborder[1],
                          allergen_heading[1] + 5 + allergens[1] + 9 + box_number[1])
        footer_height = max(business[1], 25 + use[1])
        # Every block's measured height participates in the geometry. Long
        # names/addresses grow the card or use the existing continuation path.
        height = 58 + dosage_height + 10 + body_height + 10 + footer_height + 9 + 18
        if height > page_height - 2 * top:
            continued_card(card, ordinal)
            continue
        if y - height < top:
            pdf.showPage()
            y = page_height - top
        bottom = y - height
        pdf.setLineWidth(1)
        pdf.rect(x, bottom, width, height)
        draw(paragraph("URGENT", 86, size=10, bold=True, center=True), details_left, y - 11, 86)
        pdf.rect(details_left, y - 50, 86, 23)
        draw(paragraph("On Reciept Store\nat 4°C to 8°C", 82, size=6.5, bold=True, center=True),
             details_left + 2, y - 30, 82)
        pdf.drawImage(str(logo), x + 121, y - 40, width=116, height=31,
                      preserveAspectRatio=True, mask="auto")
        draw(paragraph("CE", 116, size=8, center=True), x + 121, y - 44, 116)
        for arrow_x in (x + 291, x + 313):
            path = pdf.beginPath()
            path.moveTo(arrow_x, y - 42)
            for dx, dy in ((0, -18), (-5, -18), (3, -9), (11, -18), (6, -18), (6, -42)):
                path.lineTo(arrow_x + dx, y + dy)
            path.close()
            pdf.drawPath(path, stroke=1, fill=0)
        dose_top = y - 58
        pdf.setFillGray(0.94)
        pdf.rect(x + 0.5, dose_top - dosage_height, width - 1, dosage_height, stroke=0, fill=1)
        pdf.setFillGray(0)
        pdf.setLineWidth(0.5)
        pdf.line(x, dose_top, x + width, dose_top)
        pdf.line(x, dose_top - dosage_height, x + width, dose_top - dosage_height)
        draw(dosage, details_left, dose_top - (dosage_height - dosage[1]) / 2, width - 2 * padding)
        body_top = dose_top - dosage_height - 10
        cursor = body_top
        for caption, content, row_height in rows:
            draw(caption, details_left, cursor, 66)
            draw(content, details_left + 72, cursor, 136)
            cursor -= row_height
        # Retain the saved identity in selectable document text, independently
        # of the Box No. display ordinal.
        draw(suborder, details_left, body_top - body_height + suborder[1], details_width)
        draw(allergen_heading, allergen_left, body_top, allergen_width)
        draw(allergens, allergen_left, body_top - allergen_heading[1] - 5, allergen_width)
        draw(box_number, allergen_left, body_top - body_height + box_number[1], allergen_width)
        pdf.setStrokeGray(0.65)
        pdf.line(x + 224, body_top + 2, x + 224, body_top - body_height - 2)
        footer_top = body_top - body_height - 10
        pdf.line(details_left, footer_top + 4, x + width - padding, footer_top + 4)
        pdf.setStrokeGray(0)
        draw(business, details_left, footer_top, 164)
        # Handling symbols, not fabricated batch/manufacture/expiry values.
        footer_left = x + 190
        sx, sy = footer_left, footer_top
        pdf.rect(sx, sy - 17, 15, 17)
        p = pdf.beginPath()
        p.moveTo(sx, sy)
        p.lineTo(sx + 15, sy)
        p.lineTo(sx, sy - 17)
        p.lineTo(sx + 15, sy - 17)
        p.close()
        pdf.drawPath(p, fill=0)
        pdf.line(footer_left + 22, sy - 17, footer_left + 60, sy - 17)
        # Factory pictogram and blank reference lines from the supplied layout.
        p = pdf.beginPath()
        p.moveTo(footer_left + 77, sy - 17)
        for dx, dy in ((77, -10), (82, -14), (87, -10), (92, -14), (97, -8),
                       (100, -8), (100, 0), (103, 0), (103, -17)):
            p.lineTo(footer_left + dx, sy + dy)
        p.close()
        pdf.drawPath(p, fill=0)
        pdf.line(footer_left + 116, sy - 17, footer_left + 154, sy - 17)
        draw(use, footer_left, footer_top - 25, 158)
        pdf.line(x, bottom + 18, x + width, bottom + 18)
        draw(paragraph("HANDLE WITH CARE", width - 4, size=8.5, bold=True, center=True),
             x + 2, bottom + 15, width - 4)
        y = bottom - gap
    pdf.save()
    output.seek(0)
    return output
