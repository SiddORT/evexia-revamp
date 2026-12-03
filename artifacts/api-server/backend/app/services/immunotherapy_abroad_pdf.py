"""Unsigned authored Abroad letter, with measured, lossless continuation pages."""
import io
from datetime import date
from html import escape
from pathlib import Path
import reportlab
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Image, KeepTogether
from app.services.immunotherapy_box_pdf import LabelRenderingError
from app.services.immunotherapy_abroad_letter import preparation_error

FONT = "EvexiaAbroadVera"


def render(data):
    error = preparation_error(data)
    if error:
        raise LabelRenderingError(error)
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = set(pdfmetrics.getFont(FONT).face.charToGlyph) & set(
        pdfmetrics.getFont(FONT + "Bold").face.charToGlyph)

    def paragraph(value, *, alignment=0, bold=False, underline=False, keep_next=False):
        # Reject control/unsupported characters instead of font substitution or
        # omission. Only explicit newlines are accepted as layout characters.
        if any((ord(char) < 32 and char != "\n") or (ord(char) not in supported and char != "\n")
               for char in value):
            raise LabelRenderingError("Saved Abroad letter text contains an unsupported character. Review the saved names or Invoice Details; no incomplete PDF was published.")
        content = escape(value).replace("\n", "<br/>")
        if underline:
            content = "<u>" + content + "</u>"
        return Paragraph(content, ParagraphStyle(
            "abroad", fontName=FONT + ("Bold" if bold else ""), fontSize=11,
            leading=16, alignment=alignment, splitLongWords=True, spaceAfter=10,
            allowWidows=0, allowOrphans=0, keepWithNext=keep_next))

    company = data["company"]
    logo = Path(__file__).resolve().parents[1] / "assets/evexia-logo.png"
    output = io.BytesIO()
    document = SimpleDocTemplate(output, pagesize=A4, leftMargin=42, rightMargin=42,
                                 topMargin=30, bottomMargin=36, title="Abroad letter", author="")
    story = [Image(str(logo), width=174, height=47, kind="proportional"),
             paragraph(company["company_name"], alignment=1, bold=True),
             paragraph(company["address"], alignment=1),
             paragraph("Email: " + company["email"] + " / Cell: " + company["customer_care"], alignment=1),
             paragraph(data["registration"], alignment=1),
             paragraph(date.fromisoformat(data["date"]).strftime("%d %B %Y"), alignment=2),
             paragraph("TO WHOM SO EVER IT MAY CONCERN", alignment=1, bold=True, underline=True),
             paragraph(data["confirmation"]),
             paragraph("Patient Name: " + data["patient"]),
             paragraph("Doctor Name: " + data["doctor"])]
    # Always associate dose and allergens with the saved SUB. Never classify
    # everything as Dust Mites or imply one common dose for mixed SUBs.
    for card in data["cards"]:
        story.extend([paragraph("SUB: " + card["id"], bold=True, keep_next=True),
                      paragraph("Dose- " + card["doseMeaning"], keep_next=True),
                      paragraph("Allergens:", keep_next=True)])
        for index, item in enumerate(card["allergens"], 1):
            story.append(paragraph(f"{index}. {item['name']}"))
    # Blank space, not a copied seal, approver name, signature or sample warning.
    signatory = [paragraph("Authorized Signatory", bold=True), Spacer(1, 48),
                 paragraph(company["company_name"])]
    # Keep short signatory blocks together; exceptionally long company names
    # remain splittable rather than overflowing a single page.
    if sum(item.wrap(A4[0] - 84, 10000)[1] + item.getSpaceAfter()
           for item in signatory) < A4[1] - 100:
        story.append(KeepTogether(signatory))
    else:
        story.extend(signatory)
    document.build(story)
    output.seek(0)
    return output
