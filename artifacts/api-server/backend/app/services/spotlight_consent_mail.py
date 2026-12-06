"""Dedicated minimal consent event; no patient names, clinical details or attachments."""
import re
from html import escape
from urllib.parse import urlsplit
from app.services.email_rendering import RenderedEmail, DeliveryHTML, TOKEN, tokens

EVENT = "testimonial_marketing_consent"
TEMPLATE_ID = "e7e80000-0000-4000-8000-000000000008"
VARIABLES = ("review_url", "expiry_hours")
NOTICE = ("Permission is voluntary and is for the Doctor's marketing and promotional use. "
          "Your choice does not affect your care.")


def trusted_url(settings):
    value = settings.testimonial_consent_url or ""
    try:
        url = urlsplit(value)
        if (url.scheme != "https" or not url.hostname or url.username or url.password
                or url.query or url.fragment or url.path != "/testimonial-consent"
                or url.port == 0 or re.search(r"[\s\\<>\"']", value)):
            raise ValueError()
    except Exception:
        raise ValueError("Set TESTIMONIAL_CONSENT_URL to the trusted HTTPS /testimonial-consent page.") from None
    return value


def validate(subject, html, text):
    for source in (subject, html, text):
        tokens(source, VARIABLES)
    if re.search(r"[\x00-\x1f\x7f-\x9f]", subject):
        raise ValueError("Invalid subject.")
    if "{{review_url}}" in subject:
        raise ValueError("Keep private review links out of the email subject.")
    parsed = DeliveryHTML(html, link_token="review_url")
    visible = "".join(parsed.visible_text)
    for source in (visible, text):
        if (NOTICE not in source or "{{review_url}}" not in source or "{{expiry_hours}}" not in source):
            raise ValueError("Consent email requires the voluntary-care notice, review URL and expiry.")
    if not parsed.links:
        raise ValueError("Consent review link required.")
    from html import unescape
    if re.search(r"(?:https?|javascript|data|vbscript|file):|www\.", unescape(text + html), re.I):
        raise ValueError("Use only the server review URL.")
    return "".join(parsed.output)


def render(template, url, hours=24):
    if template.event_key != EVENT:
        raise ValueError("Consent event required.")
    html = validate(template.subject, template.html, template.text)
    values = dict(review_url=url, expiry_hours=str(hours))
    def replace(source, markup=False):
        return TOKEN.sub(lambda m: escape(values[m[1]], quote=True) if markup else values[m[1]], source)
    return RenderedEmail(replace(template.subject), replace(template.text), replace(html, True))
