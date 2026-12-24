"""MR Ledger Report files, laid out and styled as the Doctor Ledger's."""
from app.services import doctor_ledger_export as files
from app.services.order_details_export import _person

CARDS = (("Opening (INR)", "opening"), ("Debits (INR)", "debits"), ("Credits (INR)", "credits"),
         ("Due (INR)", "due"), ("Unverified (INR)", "unverified"))


def _document(data):
    """(title, header fields, column names, rows, column weights)."""
    fields = [["MR", _person(data["mr"])],
              ["Date range", f"{files._date(data['dateFrom'])} - {files._date(data['dateTo'])}"],
              ["Order Type", data["orderType"]]]
    fields += [[label, data["summary"][key]] for label, key in CARDS]
    rows = [[str(number), files._date(row["date"]),
             row["particulars"] + (" (Unverified)" if row["unverified"] else ""),
             row["debit"] or "—", row["credit"] or "—", row["balance"]]
            for number, row in enumerate(data["rows"], 1)]
    return "MR Ledger Report", fields, files.LEDGER_HEADERS, rows, (1, 2, 7, 2.4, 2.4, 2.4)


BUILDERS = {kind: (lambda data, build=build: build(data, _document), media)
            for kind, (build, media) in files.BUILDERS.items()}
