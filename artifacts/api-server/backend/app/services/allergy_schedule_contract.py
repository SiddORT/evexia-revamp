"""Fixed scheduling events; no public renderer accepts appointment recipients."""
import json
import re
import uuid
from html import escape
from zoneinfo import ZoneInfo
from app.services.account_crypto import AccountCrypto

IST = ZoneInfo("Asia/Kolkata")
EVENTS = {
    "allergy_test_scheduled": ("e7e80000-0000-4000-8000-000000000006", "Allergy test scheduled · MR", "mr"),
    "allergy_test_confirmed": ("e7e80000-0000-4000-8000-000000000007", "Allergy test confirmed · Doctor", "doctor"),
}
VARIABLES = ("recipient_name", "company_name", "patient_name", "doctor_name", "mr_name",
             "appointment_date", "appointment_time", "venue", "appointment_status")


class AppointmentCrypto(AccountCrypto):
    @staticmethod
    def aad(record_id, field):
        if field != "payload":
            raise ValueError("Unsupported appointment field")
        return f"evexia:allergy-appointment:v1:{uuid.UUID(str(record_id))}:payload".encode()

    @staticmethod
    def validate(field, value):
        if field != "payload" or not isinstance(value, str) or not 1 <= len(value) <= 20000:
            raise ValueError("Invalid appointment evidence")

    def seal(self, record_id, payload):
        return self.encrypt(record_id, "payload", json.dumps(payload, sort_keys=True, ensure_ascii=False))

    def open(self, row):
        return json.loads(self.decrypt(row.id, "payload", row.payload_ciphertext))


def render(template, values):
    from app.services.email_rendering import TOKEN, RenderedEmail, validate_template
    if template.event_key not in EVENTS or set(values) != set(VARIABLES):
        raise ValueError("Scheduling event required")
    html = validate_template(template.subject, template.html, template.text, template.event_key)
    def sub(source, markup=False):
        return TOKEN.sub(lambda m: escape(values[m[1]], quote=True) if markup else values[m[1]], source)
    subject = sub(template.subject)
    if re.search(r"[\x00-\x1f\x7f-\x9f]", subject) or len(subject) > 998:
        raise ValueError("Invalid subject")
    return RenderedEmail(subject, sub(template.text), sub(html, True))


def values(row, payload, event):
    local = row.scheduled_at.astimezone(IST)
    return dict(recipient_name=payload["mr_name" if event == "allergy_test_scheduled" else "doctor_name"],
                company_name="EVEXIA LIFE SCIENCES", patient_name=payload["patient_name"],
                doctor_name=payload["doctor_name"], mr_name=payload["mr_name"],
                appointment_date=local.strftime("%d/%m/%Y"),
                appointment_time=local.strftime("%H:%M") + " IST (Asia/Kolkata)",
                venue=payload["venue"],
                appointment_status="Pending confirmation" if event == "allergy_test_scheduled" else "Confirmed")
