import io
from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError
from pypdf import PdfReader

from test_proposals import company, location, inputs
from proposals.schemas import ProposalAddon, ProposalInputs
from proposals.compute import build_context
from proposals.render import render_proposal


def addon(name="Dedicated internet", period="monthly", price=800, quantity=2):
    return {
        "addon_id": str(uuid4()), "quantity": quantity, "price_override": None,
        "quote": {"name": name, "category": "Premium services", "description": "Additional service for this proposal.",
                  "unit_label": "unit", "billing_period": period, "unit_price": price,
                  "inherited_price": price, "price_source": "location"},
    }


def offer():
    return ProposalInputs.model_validate({
        **inputs().model_dump(), "seat_count": 10, "price_per_seat": 9000,
        "standard_price_per_seat": 10000,
        "requirements": [{"requirement": "Workstations", "seat_equivalent": 10}],
        "amenities": ["Printing", "Internet & Wi-Fi"],
        "amenity_notes": {"Printing": "10 copies per seat per month included.", "Internet & Wi-Fi": "Shared primary and secondary network."},
        "addons": [addon(), addon("Network installation", "one_time", 500, 1), addon("Additional meeting room hours", "usage", 99.99, 3)],
    })


def test_addons_reconcile_with_gst_and_seat_only_discount():
    ctx = build_context(company=company(), location_name="Demo location", location=location(), inputs=offer(), ref_no="DEMO-2026-0001")
    rows = dict(ctx["commercials"]["pricing_rows"])
    assert rows["Total Monthly Cost"].startswith("₹ 1,08,088")
    assert rows["Total Monthly Discount"].startswith("₹ 11,800")
    assert rows["One-time Addons (separate)"].startswith("₹ 590")
    assert rows["Estimated Usage Charges (separate)"].startswith("₹ 353.96")
    assert ctx["addons"]["monthly"] == "1,888"
    assert ctx["amenities"]["notes"]["Printing"].startswith("10 copies")


@pytest.mark.parametrize("value", [-1, 0.001, float("nan"), float("inf"), True, "100"])
def test_invalid_addon_prices_rejected(value):
    row = addon()
    row["quote"]["unit_price"] = value
    with pytest.raises(ValidationError):
        ProposalAddon.model_validate(row)


def test_zero_is_valid_and_duplicate_selection_rejected():
    assert ProposalAddon.model_validate(addon(price=0)).quote.unit_price == 0
    data = offer().model_dump()
    data["addons"] = [data["addons"][0], data["addons"][0]]
    with pytest.raises(ValidationError):
        ProposalInputs.model_validate(data)
    fractional = offer().model_copy(update={"addons": [ProposalAddon.model_validate(addon("Boardroom", "usage", 99.99, 1.5))]})
    ctx = build_context(company=company(), location_name="Demo", location=location(), inputs=fractional, ref_no="DEMO")
    assert ctx["addons"]["rows"][0]["quantity"] == "1.5"
    assert ctx["addons"]["usage"] == "176.99"


def test_addon_pdf_is_itemised_without_seat_allocation():
    result = render_proposal(company=company(), location_name="Demo location", location=location(),
                             inputs=offer(), ref_no="DEMO-2026-0001")
    pages = [page.extract_text() for page in PdfReader(io.BytesIO(result.final_pdf)).pages]
    text = "\n".join(pages)
    for expected in ["Selected Premium Addons", "Dedicated internet", "Network installation", "353.96",
                     "1,08,088", "10 copies per seat", "Usage-based", "One-time", "Inclusive of 18% GST"]:
        assert expected in text
    assert "Seat allocation" not in text
    # Intermediate artifact for visual regression review, not a business quote.
    target = Path(__file__).resolve().parents[2] / ".local/proposal-addons/itemised-demo.pdf"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(result.final_pdf)


def test_long_addon_list_paginates_and_retains_last_service():
    data = offer().model_dump()
    data["addons"] = [addon(f"Additional service {i:03d}", "monthly", 10, 1) for i in range(45)]
    result = render_proposal(company=company(), location_name="Demo location", location=location(),
                             inputs=ProposalInputs.model_validate(data), ref_no="DEMO-2026-0002")
    pages = [page.extract_text() for page in PdfReader(io.BytesIO(result.final_pdf)).pages]
    for i in range(45):
        assert "\n".join(pages).count(f"Additional service {i:03d}") == 1
    for index, text in enumerate(pages, 1):
        if "Additional service" in text:
            assert f"Page {index}" in text
            assert "PREMIUM ADDONS" in text
