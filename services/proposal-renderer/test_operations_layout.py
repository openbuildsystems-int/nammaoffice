"""Operating hours stay readable in the real PDF layout, including long summaries."""
import pytest
from weasyprint import HTML

from proposals.compute import build_context
from proposals.render import render_proposal
from proposals.schemas import Operations
from test_proposals import company, inputs, location


@pytest.mark.parametrize("label,summary", [
    ("Centre hours", "Mon–Sat: 8:00 AM – 9:00 PM"),
    ("24 × 6", "Monday to Saturday, 8:00 AM – 9:00 PM, including holidays"),
    ("Centre hours", "W" * 60),
])
def test_entire_operating_summary_fits_inside_its_cover_card(label, summary):
    loc = location()
    loc.operations = Operations(label=label, summary=summary, days="Mon–Sat", hours="8:00 AM – 9:00 PM")
    rendered = render_proposal(company=company(), location_name="Verified centre", location=loc,
                               inputs=inputs(), ref_no="NO-2026-0001")
    assert rendered.page_count == 5
    document = HTML(string=rendered.html).render()
    cards = [box for box in document.pages[0]._page_box.descendants()
             if box.element is not None and box.element.get("class") == "card"]
    card = cards[2]
    caption = next(box for box in card.descendants()
                   if box.element is not None and "cc" in box.element.get("class", "").split())
    lines = [box for box in caption.descendants() if type(box).__name__ == "LineBox"]
    assert len(lines) > 1, "Long operating hours should wrap instead of being truncated"
    assert max(line.position_y + line.height for line in lines) <= card.position_y + card.border_height() - card.padding_bottom + 0.5
    assert max(line.position_x + line.width for line in lines) <= card.position_x + card.border_width() - card.padding_right + 0.5
    text = "".join(box.text for box in caption.descendants() if type(box).__name__ == "TextBox")
    assert "".join(text.split()) == "".join(summary.split())


def test_summary_includes_days_once_and_retains_days_when_the_summary_omits_them():
    loc = location()
    loc.operations = Operations(label="Centre hours", summary="Mon–Sat: 8:00 AM – 9:00 PM", days="Mon–Sat", hours="8:00 AM – 9:00 PM")
    context = build_context(company=company(), location_name="Verified centre", location=loc, inputs=inputs(configuration_type="Workspace"), ref_no="NO-2026-0001")
    for key, rows in [("commercials", "pricing_rows"), ("annexure", "fixed_rows")]:
        assert dict(context[key][rows])["Operations"] == loc.operations.summary
    assert "workspace space" not in context["amenities"]["subtitle"]
    assert "workstations equivalents" not in context["annexure"]["compliance_text"]
    loc.operations.summary = "8:00 AM – 9:00 PM"
    context = build_context(company=company(), location_name="Verified centre", location=loc, inputs=inputs(), ref_no="NO-2026-0001")
    assert dict(context["commercials"]["pricing_rows"])["Operations"] == "8:00 AM – 9:00 PM · Mon–Sat"
