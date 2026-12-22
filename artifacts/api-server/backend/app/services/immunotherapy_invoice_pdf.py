"""A4 layout of the approved Settings "Immunotherapy order invoice" template."""
import base64
import io
from decimal import Decimal
from html import escape
from pathlib import Path

import reportlab
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table

from app.services.immunotherapy import ImmError

FONT = "EvexiaInvoiceVera"
WIDTH = A4[0] - 68  # page margins and frame padding
# Wording authored in the approved template; saved Invoice Details override it.
DECLARATION = ("We declare that this invoice shows the actual price of the goods described "
               "and that all particulars are true and correct")
TERMS = """1] Goods once sold will not be taken back or exchanged.
2] Seller is not responsible for any loss or damaged of goods in transit.
3] Buyer undertakes to submit prescribed GST declaration to sender on demand. Disputes if any will be subject to seller court jurisdiction.
4] Interest @18%p.a. will be charged if the payment is not made within 21 days of delivery date.
5] Cheque Return will be charged Rs.300/- Extra."""

ONES = ("", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven",
        "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen")
TENS = ("", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety")


def _words(number):
    for size, name in ((10_000_000, "Crore"), (100_000, "Lakh"), (1000, "Thousand"), (100, "Hundred")):
        if number >= size:
            head, rest = divmod(number, size)
            return f"{_words(head)} {name} {_words(rest)}".strip()
    if number < 20:
        return ONES[number]
    return f"{TENS[number // 10]} {ONES[number % 10]}".strip()


def amount_in_words(value):
    rupees, paise = divmod(int(Decimal(value) * 100), 100)
    text = f"{_words(rupees) or 'Zero'} Rupees"
    if paise:
        text += f" and {_words(paise)} Paise"
    return text + " Only"


def render(data):
    fonts = Path(reportlab.__file__).parent / "fonts"
    if FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT, str(fonts / "Vera.ttf")))
        pdfmetrics.registerFont(TTFont(FONT + "Bold", str(fonts / "VeraBd.ttf")))
    supported = set(pdfmetrics.getFont(FONT).face.charToGlyph)

    def p(value, *, bold=False, size=8, align=0):
        value = str(value).replace("\r", "").replace("\t", " ")
        if any(ord(char) not in supported and char != "\n" for char in value):
            raise ImmError("Saved invoice text contains a character the invoice font cannot print. "
                           "Review the saved names or Invoice Details.", 409, "imm_document_unavailable")
        return Paragraph(escape(value).replace("\n", "<br/>"), ParagraphStyle(
            "invoice", fontName=FONT + ("Bold" if bold else ""), fontSize=size,
            leading=size * 1.35, alignment=align, splitLongWords=True))

    def table(rows, widths, *extra, **options):
        value = Table(rows, colWidths=widths, **options)
        value.setStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), *extra])
        return value

    grid = ("GRID", (0, 0), (-1, -1), .7, colors.black)
    company = data["company"]
    saved = lambda key: (company.get(key) or "").strip()

    assets = Path(__file__).resolve().parents[1] / "assets"
    brand = [p("IMPROVING IMMUNITY", bold=True, size=11, align=1),
             Image(str(assets / "evexia-logo.png"), width=140, height=55, kind="proportional")]
    heading = [p(saved("company_name"), bold=True), p(saved("address"))]
    if saved("gstin"):
        heading.append(p("GSTIN: " + saved("gstin")))
    contact = " / ".join(value for value in (saved("email"), saved("website")) if value)
    if contact:
        heading.append(p(contact))
    if saved("customer_care"):
        heading.append(p("Customer Care No: " + saved("customer_care")))

    def party(title, person, *, gstin=False):
        address = person.get("address") if isinstance(person.get("address"), dict) else {}
        street = ", ".join(str(address[key]) for key in ("line1", "line2", "landmark", "pincode", "country")
                           if address.get(key))
        cell = [p(title, bold=True, size=8.5), p("Name: " + (person.get("name") or "-"), bold=True),
                p("Address: " + (street or "-")), p("City: " + (address.get("city") or "-")),
                p("State: " + (address.get("state") or "-")),
                p("Contact Details: " + (person.get("phone") or "-")),
                p("Email: " + (person.get("email") or "-"))]
        if gstin:
            cell.append(p("GSTIN/UNIQUE ID: -"))
        return cell

    details = [p("Invoice Details", bold=True, size=8.5), p("Invoice No: " + data["number"], bold=True),
               p("Order No: " + data["order_number"], bold=True), p("Invoice Date: " + data["date"], bold=True),
               p("Date of supply: " + data["supply_date"], bold=True),
               p("Mode of transport: " + data["transport"], bold=True)]

    story = [
        table([[brand, heading]], [WIDTH * .45, WIDTH * .55]), Spacer(1, 10),
        table([[party("Billed To Doctor Details", data["doctor"], gstin=True),
                party("Patient Details", data["patient"]), details]], [WIDTH / 3] * 3, grid),
        Spacer(1, 10), p("Finish Product :- Primary", bold=True, size=9), Spacer(1, 4),
    ]
    rows = [[p(label, bold=True) for label in
             ("Sr No.", "Product Description", "HSN Code", "Batch No", "Taxable Value(In Rs)")]]
    # No HSN is saved on Immunotherapy orders; never print the sample's code.
    rows += [[p(index), p(name), p("-"), p(batch), p(format(Decimal(amount), ",.2f"), align=2)]
             for index, (name, batch, amount) in enumerate(data["lines"], 1)]
    story.append(table(rows, [WIDTH * w for w in (.07, .43, .12, .2, .18)], grid, repeatRows=1, splitInRow=1))
    figures = [("Total Amount Before Tax", data["before_tax"]), ("Add: GST", data["tax"]),
               ("Less: Discount (Rs)", data["discount"]), ("Less/Add: Round Off", data["round_off"]),
               ("Total Amount After Tax", data["total"])]
    totals = table([[p(label, bold=True), p(format(Decimal(value), ",.2f"), bold=True, align=2)]
                    for label, value in figures], [WIDTH * .3, WIDTH * .18], grid, hAlign="RIGHT")
    story += [totals, Spacer(1, 6), p("Amount in words : " + amount_in_words(data["total"]), bold=True),
              Spacer(1, 10)]

    bank = [p("Drug License No: " + saved("drug_licenses"))] if saved("drug_licenses") else []
    labels = (("bank_name", "Bank Name"), ("account_holder", "Account Holder"), ("account_number", "A/c No"),
              ("branch", "Branch"), ("ifsc", "IFSC Code"), ("pan", "PAN No"),
              ("payment_on", "Payment on"), ("upi_id", "UPI ID"))
    payment = [p(f"{label}: {saved(key)}") for key, label in labels if saved(key)]
    if payment:
        bank += [p("Bank Details", bold=True), *payment]
    if data["qr"]:
        image = Image(io.BytesIO(base64.b64decode(data["qr"])), width=80, height=80, kind="proportional")
        image.hAlign = "LEFT"
        bank += [Spacer(1, 4), image, p("Scan to pay with any UPI App")]
    # Deliberately unsigned: no signature or seal is copied onto the invoice.
    signature = [p("For " + saved("company_name"), align=1), Spacer(1, 60), p("Authorised Signatory", align=1)]
    story.append(table([[bank or p(""), signature]], [WIDTH * .6, WIDTH * .4],
                       ("BOX", (0, 0), (-1, -1), .7, colors.black),
                       ("LINEBEFORE", (1, 0), (1, -1), .7, colors.black), splitInRow=1))
    story += [Spacer(1, 10), KeepTogether([p("Declaration :", bold=True),
                                           p(saved("declaration") or DECLARATION)]),
              Spacer(1, 6), p("TERMS OF SALE :", bold=True), p(saved("terms") or TERMS, bold=True)]

    output = io.BytesIO()
    SimpleDocTemplate(output, pagesize=A4, leftMargin=28, rightMargin=28, topMargin=28, bottomMargin=28,
                      title="Immunotherapy invoice " + data["order_number"], author="").build(story)
    return output.getvalue()
