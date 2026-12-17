import csv
import io
from openpyxl import Workbook, load_workbook
from sqlalchemy.dialects import postgresql
from app.schemas.allergens import AllergenFields
from app.services import allergen_transfer as transfer, allergens


def _xlsx_for_rows(rows_data):
    book = Workbook()
    sheet = book.active
    sheet.append(transfer.HEADERS[:9])
    for name, concentration in rows_data:
        sheet.append([name, "Pollens", "12.00", "Main Store", concentration, "5.00", "active", "Mix", "30029090"])
    output = io.BytesIO()
    book.save(output)
    book.close()
    return output.getvalue()


def test_allergen_samples_use_bare_concentration():
    csv_bytes = transfer.sample("csv")
    csv_rows = list(csv.reader(io.StringIO(csv_bytes.decode("utf-8-sig"))))
    assert csv_rows[0][4] == "Concentration"
    assert csv_rows[1][4] == "10"
    reviewed_csv = transfer.parse(csv_bytes, "allergens-sample.csv")
    assert reviewed_csv[0]["concentration"] == "10"
    assert reviewed_csv[0]["errors"] == []

    xlsx_bytes = transfer.sample("xlsx")
    workbook = load_workbook(io.BytesIO(xlsx_bytes), read_only=True)
    try:
        sheet = workbook.active
        xlsx_rows = [[cell.value for cell in row] for row in sheet.iter_rows()]
    finally:
        workbook.close()
    assert xlsx_rows[0][4] == "Concentration"
    assert xlsx_rows[1][4] == "10"
    reviewed_xlsx = transfer.parse(xlsx_bytes, "allergens-sample.xlsx")
    assert reviewed_xlsx[0]["concentration"] == "10"
    assert reviewed_xlsx[0]["errors"] == []


def test_allergen_import_accepts_and_canonicalizes_allowed_concentrations():
    cases = [
        ("Numeric 0.2", 0.2, "0.2"),
        ("Numeric 0.5", 0.5, "0.5"),
        ("Numeric 1.0", 1.0, "1"),
        ("Numeric 10", 10, "10"),
        ("Text 0.20", "0.20", "0.2"),
        ("Text 0.50", "0.50", "0.5"),
        ("Text 1.00", "1.00", "1"),
        ("Text .2", ".2", "0.2"),
        ("Text 10.00", "10.00", "10"),
        ("Unit 1 mg/mL", "1 mg/mL", "1"),
        ("Unit 1 mg/ml", "1 mg/ml", "1"),
        ("Unit 1mg/mL", "1mg/mL", "1"),
        ("Unit 0.5 MG/ML", "0.5 MG/ML", "0.5"),
        ("Unit 1.0 mg/mL", "1.0 mg/mL", "1"),
        ("Unit 10 mg/mL", "10 mg/mL", "10"),
    ]
    reviewed = transfer.parse(_xlsx_for_rows([(name, raw) for name, raw, _ in cases]), "valid.xlsx")
    assert len(reviewed) == len(cases)
    for row, (_, _, expected) in zip(reviewed, cases):
        assert row["concentration"] == expected
        assert row["errors"] == []

    csv_buffer = io.StringIO()
    writer = csv.writer(csv_buffer)
    writer.writerow(transfer.HEADERS[:9])
    for value in transfer.ALLOWED_CONCENTRATIONS:
        writer.writerow([f"Allergen {value}", "Pollens", "12.00", "Main Store", value, "5.00", "active", "Mix", "30029090"])
        writer.writerow([f"Allergen {value} unit", "Pollens", "12.00", "Main Store", f"{value} mg/mL", "5.00", "active", "Mix", "30029090"])
    reviewed_csv = transfer.parse(csv_buffer.getvalue().encode("utf-8"), "all-allowed.csv")
    expected_csv = [value for value in transfer.ALLOWED_CONCENTRATIONS for _ in range(2)]
    for row, value in zip(reviewed_csv, expected_csv):
        assert row["concentration"] == value
        assert row["errors"] == []


def test_allergen_import_rejects_unsupported_units_and_concentrations():
    invalid_cases = [
        ("Percent 10%", "10%"),
        ("Unsupported unit 1 mg/L", "1 mg/L"),
        ("Unsupported unit 1 mcg/mL", "1 mcg/mL"),
        ("Out of list 1.5", 1.5),
        ("Out of list 1.5 mg/mL", "1.5 mg/mL"),
        ("Out of list 0", 0),
        ("Out of list 0 mg/mL", "0 mg/mL"),
        ("Out of list 11", 11),
        ("Out of list 11 mg/mL", "11 mg/mL"),
        ("Blank", ""),
    ]
    reviewed = transfer.parse(_xlsx_for_rows(invalid_cases), "invalid.xlsx")
    assert len(reviewed) == len(invalid_cases)
    for row, (_, raw) in zip(reviewed, invalid_cases):
        assert row["concentration"] == ("" if raw == "" else str(raw))
        assert row["errors"] == [transfer.CONCENTRATION_ERROR]


def test_allergen_search_predicate_matches_canonical_for_mg_ml_query():
    compiled = [
        str(cond.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
        for cond in allergens.predicates(query="1 mg/mL")
    ]
    search_sql = compiled[1]
    assert "allergen_products.concentration = '1'" in search_sql
    assert "lower(allergen_products.concentration) = '1 mg/ml'" in search_sql
    assert "allergen_products.concentration ILIKE '%%1 mg/mL%%'" in search_sql

    non_canonical = [
        str(cond.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
        for cond in allergens.predicates(query="10%")
    ]
    assert "allergen_products.concentration =" not in non_canonical[1]


def test_general_allergen_fields_preserve_historical_and_dilution_descriptions():
    dilution = AllergenFields(
        name="Glycerinated Saline Diluent",
        category_id="00000000-0000-0000-0000-000000000001",
        storage_location_id="00000000-0000-0000-0000-000000000002",
        gst="12",
        hsn_code="30029090",
        concentration="50% Glycerinated Buffered Saline",
        threshold_limit="10",
        status="active",
        mix=True,
    )
    assert dilution.concentration == "50% Glycerinated Buffered Saline"

    historical = AllergenFields(
        name="Historical Allergen",
        category_id="00000000-0000-0000-0000-000000000001",
        storage_location_id="00000000-0000-0000-0000-000000000002",
        gst="12",
        hsn_code="30029090",
        concentration="10 mg/mL",
        threshold_limit="5",
        status="active",
        mix=True,
    )
    assert historical.concentration == "10 mg/mL"
