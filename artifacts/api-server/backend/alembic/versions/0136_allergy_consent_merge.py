"""DDL-free source join for independently staged Allergy Results and consent.

Neither feature is activated by adding this source node. The unchanged
development contract and separately reviewed operator revision boundaries still
govern execution; this join does not expand either feature's activation approval.
"""

revision = "0136_allergy_consent_merge"
down_revision = ("0135_allergy_results", "0135_testimonial_consent")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    pass
