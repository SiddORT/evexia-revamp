"""Anonymous, purpose-bound email-link review. No portal/session grants."""
from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.core.config import get_settings
from app.schemas.spotlight_consent import (
    LinkInput, ConsentMedia, ConsentDecide, SpotlightConsentLinkReview, SpotlightConsentDecisionResult,
)
from app.services import spotlight as service, spotlight_consent as consent
from app.services.password_recovery import rate_limit


def limited(request: Request, response: Response, db: Session = Depends(get_db)):
    response.headers.update({
        "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    })
    # Existing forwarding middleware resolves client identity before this point.
    ip = request.client.host if request.client else "unknown"
    if not rate_limit(db, get_settings(), "testimonial-link-ip", [ip], 180):
        service.fail("Too many requests. Please try again later.", 429, "spotlight_rate")


router = APIRouter(prefix="/spotlight-consent", tags=["Private testimonial consent"],
                   dependencies=[Depends(limited)])


@router.post("/review", response_model=SpotlightConsentLinkReview, operation_id="reviewTestimonialConsentLink")
def review(body: LinkInput, db: Session = Depends(get_db)):
    return service.transaction(db, lambda: consent.link_review(db, get_settings(), body.token))


@router.post("/decisions", response_model=SpotlightConsentDecisionResult, operation_id="decideTestimonialConsentLink")
def decide(body: ConsentDecide, db: Session = Depends(get_db)):
    return service.transaction(db, lambda: consent.decide(db, get_settings(), body))


@router.post("/image", operation_id="readTestimonialConsentMedia")
def image(body: ConsentMedia, db: Session = Depends(get_db)):
    raw, media = service.transaction(db, lambda: consent.media(db, get_settings(), body))
    return Response(raw, media_type=media, headers={
        "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
    })
