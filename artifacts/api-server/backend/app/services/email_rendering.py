"""Literal, single-pass rendering; authored source and delivered HTML are separate."""
import re
from dataclasses import dataclass
from html import escape, unescape
from html.parser import HTMLParser
from urllib.parse import urlsplit

VARIABLES = ("recipient_name", "company_name", "reset_url", "expiry_minutes")
INVITATION_VARIABLES = (*VARIABLES, "portal_name", "login_id")
TOKEN = re.compile(r"\{\{([a-z][a-z0-9_]*)\}\}")
LOGO_CID = "evexia-logo@evexia"
LOGO_SOURCE = "/images/evexia-logo.png"
TAGS = set("table tbody thead tfoot tr td th p div span br hr strong b em i u small h1 h2 h3 h4 ul ol li a img".split())
ATTRS = set("align valign width height cellpadding cellspacing border colspan rowspan alt title style".split())
STYLE_PROPERTIES = set("background-color color padding padding-top padding-bottom padding-left padding-right margin margin-top margin-bottom margin-left margin-right font-family font-size font-weight font-style text-align text-decoration line-height letter-spacing border border-radius border-collapse max-width width height display overflow-wrap".split())


def tokens(source, allowed):
    found = set(TOKEN.findall(source))
    remainder = TOKEN.sub("", source)
    # CSS braces and template-code expressions are deliberately unsupported.
    if "{" in remainder or "}" in remainder or not found <= set(allowed):
        raise ValueError("Unknown, unavailable or malformed template variables.")
    return found


class DeliveryHTML(HTMLParser):
    def __init__(self, source, *, link_token="reset_url"):
        super().__init__(convert_charrefs=True)
        if link_token not in ("reset_url", "order_details_url", "review_url"):
            raise ValueError("Unsupported server link.")
        self.link_token = "{{" + link_token + "}}"
        self.output = []
        self.links = 0
        self.visible_text = []
        self.stack = []
        self.feed(source)
        self.close()
        if self.stack:
            raise ValueError("Close all HTML formatting elements.")

    def handle_starttag(self, tag, attrs):
        if tag not in TAGS:
            raise ValueError("Unsupported HTML element.")
        if len({k for k, _ in attrs}) != len(attrs):
            raise ValueError("Duplicate HTML attributes.")
        clean = []
        for key, value in attrs:
            if value is None or re.search(r"[\x00-\x1f\x7f-\x9f]", value):
                raise ValueError("Invalid HTML attribute.")
            if key == "href" and tag == "a":
                if value != self.link_token:
                    raise ValueError("Links must use the assigned server-owned URL variable.")
                self.links += 1
            elif key == "src" and tag == "img":
                if value != LOGO_SOURCE:
                    raise ValueError("Only the bundled EVEXIA logo is supported.")
                value = "cid:" + LOGO_CID
            elif key not in ATTRS:
                raise ValueError("Unsupported HTML attribute.")
            elif "{{" in value or "}}" in value:
                raise ValueError("Variables are unavailable in formatting attributes.")
            elif key == "style":
                for declaration in value.split(";"):
                    if not declaration.strip():
                        continue
                    prop, sep, css = declaration.partition(":")
                    if (not sep or prop.strip().lower() not in STYLE_PROPERTIES
                            or not re.fullmatch(r"[a-zA-Z0-9 #.,%()\-]+", css.strip())
                            or re.search(r"url|expression|image|var\s*\(|attr\s*\(", css, re.I)):
                        raise ValueError("Unsupported inline styling.")
            # Validate authored attributes above before normalizing the sole
            # allowed image. Do not weaken the existing source restrictions.
            if not (tag == "img" and key in ("width", "height", "alt", "style")):
                clean.append(f'{key}="{escape(value, quote=True)}"')
        if tag == "a" and not any(k == "href" for k, _ in attrs):
            raise ValueError("Links require the assigned server-owned URL.")
        if tag == "img" and not any(k == "src" for k, _ in attrs):
            raise ValueError("Images require the bundled logo.")
        if tag == "img":
            clean.extend(['alt="EVEXIA Life Sciences"', 'width="154"',
                          'style="display:inline-block;max-width:100%;height:auto"'])
        self.output.append("<" + tag + (" " + " ".join(clean) if clean else "") + ">")
        if tag not in ("img", "br", "hr"):
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in ("img", "br", "hr"):
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if not self.stack or self.stack.pop() != tag:
            raise ValueError("HTML elements must be correctly nested.")
        self.output.append(f"</{tag}>")

    def handle_data(self, data):
        self.visible_text.append(data)
        self.output.append(escape(data, quote=False))

    def handle_decl(self, decl):
        raise ValueError("HTML declarations are unsupported.")

    def unknown_decl(self, data):
        raise ValueError("HTML declarations are unsupported.")

    def handle_pi(self, data):
        raise ValueError("HTML processing instructions are unsupported.")


def validate_template(subject, html, text, event_key):
    if event_key == "testimonial_marketing_consent":
        from app.services.spotlight_consent_mail import validate
        return validate(subject, html, text)
    from app.services.allergy_schedule_contract import EVENTS as SCHEDULE_EVENTS, VARIABLES as SCHEDULE_VARIABLES
    if event_key in SCHEDULE_EVENTS:
        for source in (subject, html, text):
            tokens(source, SCHEDULE_VARIABLES)
        if re.search(r"[\x00-\x1f\x7f-\x9f]", subject):
            raise ValueError("Invalid subject header.")
        parsed = DeliveryHTML(html)
        # Appointments have no supported URL token: no arbitrary action links.
        if parsed.links:
            raise ValueError("Appointment email does not support links.")
        visible = "".join(parsed.visible_text)
        for field in ("patient_name", "doctor_name", "mr_name", "appointment_date",
                      "appointment_time", "venue", "appointment_status"):
            token = "{{" + field + "}}"
            if token not in visible or token not in text:
                raise ValueError("Appointment HTML and text require all supported appointment details.")
        return "".join(parsed.output)
    from app.services.immunotherapy_placement_notification import ASSIGNMENT, EMAIL_VARIABLES as PLACEMENT_VARIABLES
    if event_key == ASSIGNMENT:
        for source in (subject, html, text):
            tokens(source, PLACEMENT_VARIABLES)
        if re.search(r"[\x00-\x1f\x7f-\x9f]", subject):
            raise ValueError("Invalid subject header.")
        parsed = DeliveryHTML(html, link_token="order_details_url")
        # Historical source remains readable; new placeholders must be usable
        # in both alternatives. Only the dedicated URL can become an href.
        visible = "".join(parsed.visible_text)
        for field in ("allergen_list", "order_details_url"):
            token = "{{" + field + "}}"
            if token in html + text and (token not in visible or token not in text):
                raise ValueError("Placement additions require visible HTML and plain text.")
        return "".join(parsed.output)
    if event_key not in (None, "password_recovery", "account_invitation", "mr_invitation", "doctor_invitation"):
        raise ValueError("Unsupported backend event.")
    allowed = INVITATION_VARIABLES if event_key in ("account_invitation", "mr_invitation", "doctor_invitation") else VARIABLES
    tokens(subject, allowed)
    tokens(html, allowed)
    tokens(text, allowed)
    if re.search(r"[\r\n\x00-\x1f\x7f-\x9f]", subject):
        raise ValueError("Invalid subject header.")
    parsed = DeliveryHTML(html)
    if event_key:
        visible = "".join(parsed.visible_text)
        if (not parsed.links or "{{reset_url}}" not in visible or "{{reset_url}}" not in text
                or "{{expiry_minutes}}" not in text or "{{expiry_minutes}}" not in visible):
            raise ValueError("Recovery requires a reset link, visible fallback URL and expiry in both HTML and plain text.")
        if event_key in ("account_invitation", "mr_invitation", "doctor_invitation") and any(
                "{{" + field + "}}" not in source
                for source in (visible, text) for field in ("portal_name", "login_id", "company_name")):
            raise ValueError("Invitation HTML and text require portal, User ID and EVEXIA branding variables.")
        # Prevent author-supplied fallback destinations, including encoded URLs.
        if re.search(r"(?:https?|javascript|data|vbscript|file):|www\.", unescape(text + html), re.I):
            raise ValueError("Use {{reset_url}}, not an authored URL.")
    return "".join(parsed.output)


@dataclass(frozen=True)
class RenderedEmail:
    subject: str
    text: str
    html: str


def render_recovery(template, *, recipient_name, reset_url, expiry_minutes, portal_name=None, login_id=None):
    if template.event_key not in ("password_recovery", "account_invitation", "mr_invitation", "doctor_invitation"):
        raise ValueError("Recovery event mapping unavailable.")
    url = urlsplit(reset_url)
    # Doctor and MR recovery keep their non-secret presentation context. The
    # caller derives portal_name from the persisted identity, not public query input.
    recovery_queries = ({"Doctor portal": ("portal=doctor",), "MR portal": ("portal=mr",)}
                        .get(portal_name, ("",)))
    expected_queries = {"account_invitation": ("invitation=1&portal=admin",),
                        "doctor_invitation": ("invitation=1&portal=doctor",),
                        "mr_invitation": ("invitation=1&portal=mr",)}.get(template.event_key, recovery_queries)
    if (url.scheme != "https" or not url.hostname or url.username or url.password or url.query not in expected_queries
            or url.path.rstrip("/") != "/reset-password"
            or not re.fullmatch(r"token=[A-Za-z0-9_.-]+", url.fragment)
            or re.search(r"[\s\\<>\"']", reset_url)):
        raise ValueError("Invalid server recovery URL.")
    return _render(template, recipient_name=recipient_name, reset_url=reset_url,
                   expiry_minutes=expiry_minutes, portal_name=portal_name, login_id=login_id)


def render_test(template):
    """Narrow test renderer: no caller-provided values, URL, token or live render bypass."""
    if template.event_key == "testimonial_marketing_consent":
        from app.services.spotlight_consent_mail import render
        result = render(template, "https://email-sample.invalid/not-a-consent-action", hours="24 (fictional)")
        return RenderedEmail("[TEST — EVEXIA] " + result.subject,
                             "TEST EMAIL — no patient request or decision created.\n\n" + result.text,
                             "<p>TEST EMAIL — no patient request or decision created.</p>" + result.html)
    from app.services.allergy_schedule_contract import EVENTS as SCHEDULE_EVENTS, render as render_schedule
    if template.event_key in SCHEDULE_EVENTS:
        result = render_schedule(template, dict(
            recipient_name="Fictional recipient", company_name="EVEXIA LIFE SCIENCES",
            patient_name="Fictional Patient", doctor_name="Fictional Doctor", mr_name="Fictional MR",
            appointment_date="01/12/2026", appointment_time="14:30 IST (Asia/Kolkata)",
            venue="Fictional saved clinic address",
            appointment_status="Pending confirmation" if template.event_key == "allergy_test_scheduled" else "Confirmed"))
        return RenderedEmail("[TEST — EVEXIA] " + result.subject,
                             "TEST EMAIL — no appointment created or confirmed.\n\n" + result.text,
                             "<p>TEST EMAIL — no appointment created or confirmed.</p>" + result.html)
    from app.services.immunotherapy_placement_notification import ASSIGNMENT
    if template.event_key == ASSIGNMENT:
        from app.services.order_event_contract import render
        validate_template(template.subject, template.html, template.text, template.event_key)
        result = render(template, dict(mr_name="Fictional MR Member", patient_name="Fictional Patient",
                                       placement_date="03/11/2026",
                                       allergen_list="Fictional group A\n• Fictional Allergen Alpha\n• Fictional Allergen Beta\n\nFictional group B\n• Fictional Allergen Alpha",
                                       order_details_url="https://email-sample.invalid/admin/orders/immunotherapy/00000000-0000-4000-8000-000000000000"))
        return RenderedEmail("[TEST — EVEXIA] " + result.subject,
                             "TEST EMAIL — fictional placement; no order was created.\n\n" + result.text,
                             "<p>TEST EMAIL — fictional placement; no order was created.</p>" + result.html)
    mr = template.event_key == "mr_invitation"
    doctor = template.event_key == "doctor_invitation"
    rendered = _render(template, recipient_name="Fictional Doctor" if doctor else "Fictional MR Member" if mr else "Fictional Staff Member",
                       reset_url="https://email-sample.invalid/not-an-account-action",
                       expiry_minutes="15 (fictional)", portal_name="Doctor portal" if doctor else "MR portal" if mr else "Admin workspace",
                       login_id="doctor@example.invalid" if doctor else "mr.fictional" if mr else "staff@example.com")
    return RenderedEmail("[TEST — EVEXIA] " + rendered.subject,
                         "TEST EMAIL — fictional samples; links cannot activate or recover an account.\n\n" + rendered.text,
                         '<p style="font-family:Arial,sans-serif;color:#187368">TEST EMAIL — fictional samples; action links are nonfunctional.</p>' + rendered.html)


def _render(template, *, recipient_name, reset_url, expiry_minutes, portal_name, login_id):
    # All values are server-owned. Names never become markup, attributes or headers.
    greeting = " ".join(str(recipient_name or "there").split())[:100]
    greeting = re.sub(r"[\x00-\x1f\x7f-\x9f]", "", greeting) or "there"
    values = dict(recipient_name=greeting, company_name="EVEXIA LIFE SCIENCES",
                  reset_url=reset_url, expiry_minutes=str(expiry_minutes))
    if template.event_key in ("account_invitation", "mr_invitation", "doctor_invitation"):
        values.update(portal_name=portal_name, login_id=login_id)
    html = validate_template(template.subject, template.html, template.text, template.event_key)
    def sub(source, html=False):
        return TOKEN.sub(lambda m: escape(values[m[1]], quote=True) if html else values[m[1]], source)
    subject = sub(template.subject)
    if re.search(r"[\x00-\x1f\x7f-\x9f]", subject) or len(subject) > 998:
        raise ValueError("Invalid rendered subject.")
    from app.services.email_presentation import delivery_presentation, ACCOUNT_TITLES
    return RenderedEmail(subject, sub(template.text),
                         delivery_presentation(sub(html, True), source=html,
                             title=ACCOUNT_TITLES.get(template.event_key, "")))
