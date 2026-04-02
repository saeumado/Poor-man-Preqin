from transform import (
    clean_scalar,
    dedupe_contacts,
    normalize_column_name,
    parse_boolean,
    parse_number,
    split_multi_value,
)


assert clean_scalar(" Unknown ") is None
assert clean_scalar("  hello ") == "hello"

assert (
    normalize_column_name("PE: TOTAL FUNDS RAISED LAST 10 YEARS (USD MN)")
    == "pe_total_funds_raised_last_10_years_usd_mn"
)

assert parse_number("1,234.5") == 1234.5
assert parse_number("(42.8)") == -42.8
assert parse_number("n/a") is None

assert parse_boolean("Yes") is True
assert parse_boolean("N") is False
assert parse_boolean("Maybe") is None

assert split_multi_value("North America; Europe / Asia") == [
    "North America",
    "Europe",
    "Asia",
]

rows = dedupe_contacts(
    [
        {"contact_id": "1", "firm_id": "a", "email": "x@y.com", "name": "Alex"},
        {"contact_id": "1", "firm_id": "a", "email": "x@y.com", "name": "Alex"},
        {"contact_id": "2", "firm_id": "a", "email": "b@y.com", "name": "Blair"},
    ]
)
assert len(rows) == 2

print("All ETL helper tests passed.")
