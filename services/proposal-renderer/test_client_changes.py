import io
from decimal import Decimal

import pytest
from pydantic import ValidationError
from pypdf import PdfReader

from test_proposals import company, location, inputs, _png
from proposals.compute import build_context, format_inr, inclusive
from proposals.render import render_proposal
from proposals.schemas import Terms


@pytest.mark.parametrize("value", ["", "GST applies", "101%", "-18%", "18% or 12%", "18.001%", "18"])
def test_ambiguous_tax_is_rejected(value):
    with pytest.raises(ValidationError):
        Terms(gst=value)


def test_discount_money_and_paise():
    assert inclusive(99, Decimal(18)) == Decimal("116.82")
    assert format_inr(Decimal("12345.67")) == "12,345.67"
    args = dict(company=company(), location_name="Trichy", location=location(), ref_no="QA-2026-0001")
    context = build_context(**args, inputs=inputs(standard_price_per_seat=10000))
    rows = dict(context["commercials"]["pricing_rows"])
    assert rows["Discount per Seat"] == "₹ 590 (5%) per month\nInclusive of 18% GST"
    assert rows["Total Monthly Discount"] == "₹ 76,110\nInclusive of 18% GST"
    assert rows["Total Monthly Cost"] == "₹ 14,46,090 per month\nInclusive of 18% GST"
    for standard in [None, 9500, 9000]:
        rows = dict(build_context(**args, inputs=inputs(standard_price_per_seat=standard))["commercials"]["pricing_rows"])
        assert "Discount per Seat" not in rows


def test_discount_pdf_keeps_terms_on_commercial_page_and_removes_seat_allocation():
    result = render_proposal(company=company(), location_name="PLA Complex, Trichy", location=location(),
                             inputs=inputs(standard_price_per_seat=10000), ref_no="QA-2026-0001")
    pages = [page.extract_text() for page in PdfReader(io.BytesIO(result.final_pdf)).pages]
    assert len(pages) == 5
    assert "Discount per Seat" in pages[1]
    assert "Yearly Escalation" in pages[1]
    assert "BASIS OF PRICING" in pages[1]
    assert "76,110" in pages[1]
    assert "Seat allocation" not in " ".join(pages)
    assert "+ GST" not in " ".join(pages)
    assert "Inclusive of 18% GST" in pages[1]


@pytest.mark.parametrize("count", [17, 80])
def test_all_selected_amenities_print_across_pages(count):
    # Long labels force wrapping as well as pagination, including the final row.
    labels = [f"Amenity {i:03d}: Dedicated workspace support and services for every team member"
              for i in range(count)]
    loc = location().model_copy(update={"amenities": labels})
    result = render_proposal(company=company(), location_name="PLA Complex, Trichy", location=loc,
                             inputs=inputs(amenities=labels), ref_no="QA-2026-0002",
                             map_image=_png(80, 40), map_mime="image/png")
    for pdf in [result.final_pdf, result.preview_pdf]:
        pages = [page.extract_text() for page in PdfReader(io.BytesIO(pdf)).pages]
        text = "".join("".join(pages).split())
        for label in labels:
            assert text.count("".join(label.split())) == 1, label
        assert "INCLUDEDASSTANDARD" in text
        assert "SBIOfficersColony" in text
        assert "Next Steps" in pages[-1]
        if count == 80:
            assert len(pages) > 5
            # Continuations retain both the running title and page number.
            for index, page in enumerate(pages, 1):
                if "Amenity " in page:
                    assert "AMENITIES & LOCATION" in page
                    assert f"Page {index}" in page
