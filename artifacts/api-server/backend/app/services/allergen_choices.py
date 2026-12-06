"""Selectable category policy, separate from saved records and inventory."""
import re
from app.db.product_category_models import ProductCategory, normalized_name


def category_choice():
    # Match the catalogue's normalized exact-name convention, not substrings
    # or the category currently containing the bound inventory material.
    return normalized_name(ProductCategory.name) != "dilution"


def is_dilution_category(name):
    return re.sub(r"\s+", " ", name).strip().lower() == "dilution"
