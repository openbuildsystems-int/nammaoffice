"""Proposal Generator: computation, state machine, rendering. All DB-free."""
from __future__ import annotations

import uuid
from datetime import date

import pytest
from pydantic import ValidationError

from proposals import state
from proposals.compute import (
    build_context,
    format_inr,
    format_long_date,
    join_and,
    sentence_words,
    title_words,
)
from proposals.render import (
    RendererUnavailable,
    client_size_class,
    data_uri,
    render_html,
    render_proposal,
)
from proposals.schemas import (
    CompanyProfile,
    Facility,
    LocationConfig,
    ProposalInputs,
    RequirementRow,
    Terms,
)

# ------------------------------------------------------------------ fixtures


def company() -> CompanyProfile:
    return CompanyProfile(
        legal_name="NammaOffice",
        brand_name="NAMMAOFFICE",
        tagline="Your Coworking Destination for Tier-2 & 3 Cities",
        gstin="33AAWFN4072F1Z2",
        phone="+91 90878 00878",
        email="salesdirector@nammaoffice.com",
        website="www.nammaoffice.com",
        signatory_name="Pramod Bellad",
        signatory_title="Sales Director – NAMMAOFFICE",
    )


def location() -> LocationConfig:
    return LocationConfig(
        short_name="Trichy",
        address_lines=["PLA Complex, SBI Officers Colony, Major Saravanan Road", "Cantonment, Trichy 620001"],
        maps_url="https://maps.app.goo.gl/x",
        amenities=["High-speed Wi-Fi & LAN", "Uninterrupted power supply (UPS) & backup"],
        facilities=[Facility(label="Power backup", value="UPS with generator backup")],
        parking={"bikes_included": 30, "bike_extra_rate": 100, "bike_extra_max": 30,
                 "cars_included": 2, "car_extra_rate": 750, "car_extra_max": 4},
    )


def inputs(**over) -> ProposalInputs:
    base = dict(
        client_name="Pan Gulf Technologies Limited",
        client_descriptor="Engineering Company",
        seat_count=129,
        price_per_seat=9500,
        terms=Terms(),
        requirements=[
            RequirementRow(requirement="Workstations", proposed="97 seats", seat_equivalent=97),
            RequirementRow(requirement="Conference Room", proposed="15 seats × 1", seat_equivalent=15),
            RequirementRow(requirement="MD Cabin", proposed="3-seater × 1", seat_equivalent=3),
            RequirementRow(requirement="MD Cabins", proposed="4-seater × 2", seat_equivalent=8),
            RequirementRow(requirement="Store Room", proposed="Equivalent to 2 seats", seat_equivalent=2),
            RequirementRow(requirement="Server Room", proposed="N+1 power & cooling", seat_equivalent=4),
        ],
        proposal_date=date(2026, 8, 24),
        validity_days=30,
    )
    base.update(over)
    return ProposalInputs(**base)


def ctx(**over) -> dict:
    return build_context(
        company=company(), location_name="PLA Complex, Trichy", location=location(),
        inputs=inputs(**over), ref_no="NO-2026-0001",
    )


# --------------------------------------------------------------- formatting


@pytest.mark.parametrize(
    "n, s",
    [(0, "0"), (500, "500"), (9500, "9,500"), (100000, "1,00,000"),
     (1225500, "12,25,500"), (12345678, "1,23,45,678"), (-9500, "-9,500")],
)
def test_format_inr_indian_grouping(n, s):
    assert format_inr(n) == s


def test_format_long_date():
    assert format_long_date(date(2026, 8, 4)) == "4 August 2026"


def test_word_helpers():
    assert title_words("managed office") == "Managed Office"
    assert sentence_words("MD Cabin") == "MD cabin"
    assert sentence_words("Conference Room") == "conference room"
    assert join_and(["a"]) == "a"
    assert join_and(["a", "b", "c"]) == "a, b and c"




# --------------------------------------------------------------- validation


def test_seat_equivalents_must_add_up():
    with pytest.raises(ValidationError) as exc:
        inputs(seat_count=130)
    assert "add up to 129" in str(exc.value)


def test_unknown_fields_are_refused():
    with pytest.raises(ValidationError):
        CompanyProfile(legal_name="X", gst_number="nope")


def test_location_rejects_non_http_maps_link():
    with pytest.raises(ValidationError):
        LocationConfig(short_name="T", address_lines=["a"], maps_url="javascript:alert(1)")


def test_location_drops_blank_lines():
    loc = LocationConfig(short_name="T", address_lines=["a", "  ", "b"])
    assert loc.address_lines == ["a", "b"]


# -------------------------------------------------------------- computation


def test_context_totals_and_sentences():
    c = ctx()
    assert c["cover"]["stats"][1]["value"] == "₹14,46,090"
    assert ("Total Monthly Cost", "₹ 14,46,090 per month\nInclusive of 18% GST") in c["commercials"]["pricing_rows"]
    assert ("Client Name", "Pan Gulf Technologies Limited – Engineering Company") in c["commercials"]["pricing_rows"]
    assert c["cover"]["subtitle"] == "Managed Office Proposal  ·  PLA Complex, Trichy"
    assert "Ref: NO-2026-0001" in c["cover"]["date_line"]
    assert "24 August 2026" in c["cover"]["date_line"]
    assert "Valid for 30 days" in c["cover"]["date_line"]
    assert c["annexure"]["total_seats"] == "129 seats"
    assert c["annexure"]["compliance_text"].startswith("The proposed configuration meets the stated requirement of 129 seats")
    assert "MD cabin" in c["annexure"]["compliance_text"]
    assert "seat_bars" not in c["annexure"]
    assert "Seat allocation" not in render_html(c)
    assert c["amenities"]["parking_lines"][0] == "30 bike parks included · ₹118 each for up to 30 more (inclusive of GST)"
    assert "129 seats ready to occupy" in c["amenities"]["operational_fit"]


def test_location_defaults_apply_unless_overridden():
    assert ctx()["cover"]["basis"][0] == "Configuration type: Managed office"
    c = ctx(configuration_type="Dedicated office", workstation_size="5 ft × 2.5 ft")
    assert c["cover"]["basis"][0] == "Configuration type: Dedicated office"
    assert c["cover"]["basis"][3] == "Workstation size: 5 ft × 2.5 ft"
    assert c["cover"]["subtitle"].startswith("Dedicated Office Proposal")


def test_parking_line_without_extras():
    loc = LocationConfig(short_name="T", address_lines=["a"], parking={"bikes_included": 10})
    c = build_context(company=company(), location_name="X", location=loc, inputs=inputs(), ref_no="R")
    assert c["amenities"]["parking_lines"] == ["10 bike parks included"]


# ------------------------------------------------------------ state machine

ADMIN = state.Actor(user_id=uuid.uuid4(), is_admin=True)
OTHER_ADMIN = state.Actor(user_id=uuid.uuid4(), is_admin=True)
MEMBER = state.Actor(user_id=uuid.uuid4(), is_admin=False)


def test_visibility():
    assert state.can_view(ADMIN, MEMBER.user_id)
    assert state.can_view(MEMBER, MEMBER.user_id)
    assert not state.can_view(MEMBER, ADMIN.user_id)


def test_decision_rules():
    kw = dict(status=state.PENDING, version_status=state.V_PENDING, version_is_current=True)
    assert state.decision_check(MEMBER, **kw) == "approver_required"
    # Admins approve their own proposals too (decided 2026-09-04).
    assert state.decision_check(ADMIN, **kw) is None
    assert state.decision_check(OTHER_ADMIN, **kw) is None
    assert state.decision_check(OTHER_ADMIN, **{**kw, "version_is_current": False}) == "version_superseded"
    assert state.decision_check(OTHER_ADMIN, **{**kw, "version_status": state.V_APPROVED}) == "already_decided"
    assert state.decision_check(OTHER_ADMIN, **{**kw, "status": state.ARCHIVED}) == "proposal_archived"


def test_download_only_for_current_approved_version():
    assert state.download_check(version_status=state.V_APPROVED, version_is_current=True) is None
    assert state.download_check(version_status=state.V_PENDING, version_is_current=True) == "not_approved"
    assert state.download_check(version_status=state.V_REJECTED, version_is_current=True) == "not_approved"
    assert state.download_check(version_status=state.V_APPROVED, version_is_current=False) == "version_superseded"


def test_regenerate_and_archive_rules():
    assert state.regenerate_check(MEMBER, MEMBER.user_id, state.APPROVED) is None
    assert state.regenerate_check(MEMBER, ADMIN.user_id, state.PENDING) == "forbidden"
    assert state.regenerate_check(ADMIN, MEMBER.user_id, state.ARCHIVED) == "proposal_archived"
    assert state.archive_check(ADMIN, MEMBER.user_id, state.REJECTED) is None
    assert state.status_after_decision(True) == (state.APPROVED, state.V_APPROVED)
    assert state.status_after_decision(False) == (state.REJECTED, state.V_REJECTED)


# ----------------------------------------------------------------- rendering


def test_html_escapes_user_text_and_has_five_sections():
    c = ctx(client_name="<script>alert(1)</script> & Co")
    c["cover"]["client_size"] = client_size_class(c["cover"]["client_name"])
    html = render_html(c)
    assert "<script>" not in html
    assert "&lt;script&gt;" in html
    assert html.count("<section class=\"sheet") == 4
    assert html.count('class="cover"') == 1
    assert "DRAFT · PENDING APPROVAL" not in html
    c["watermark"] = True
    assert "DRAFT · PENDING APPROVAL" in render_html(c)


def test_client_size_steps_down_for_long_names():
    assert client_size_class("Acme") == "s36"
    assert client_size_class("A" * 40) == "s28"
    assert client_size_class("A" * 80) == "s22"


def test_data_uri_only_for_allowed_images():
    assert data_uri(b"x", "image/png").startswith("data:image/png;base64,")
    assert data_uri(b"x", "image/svg+xml") is None
    assert data_uri(None, "image/png") is None


def test_pdf_renders_five_pages_with_the_numbers():
    """Full render through WeasyPrint. Skipped only where its native libraries
    are missing (CI installs them; the backend image ships them)."""
    try:
        r = render_proposal(
            company=company(), location_name="PLA Complex, Trichy", location=location(),
            inputs=inputs(), ref_no="NO-2026-0001",
        )
    except RendererUnavailable as exc:
        pytest.skip(f"weasyprint unavailable: {exc}")
    assert r.page_count == 5
    assert r.final_pdf[:5] == b"%PDF-"
    assert r.preview_pdf[:5] == b"%PDF-"
    assert r.final_pdf != r.preview_pdf
    assert len(r.sha256) == 64
    from pypdf import PdfReader
    import io
    text = " ".join(p.extract_text() for p in PdfReader(io.BytesIO(r.final_pdf)).pages)
    assert "Pan Gulf Technologies Limited" in text
    assert "14,46,090" in text
    assert "NO-2026-0001" in text
    assert "DRAFT" not in text
    preview_text = " ".join(p.extract_text() for p in PdfReader(io.BytesIO(r.preview_pdf)).pages)
    assert "DRAFT" in preview_text


# ------------------------------------------------------------- notifications




# --------------------------------------------------------- more edge cases


def test_stat_values_shrink_when_long():
    from proposals.compute import stat_size_class
    assert stat_size_class("129") == ""
    assert stat_size_class("₹12,25,500") == ""
    assert stat_size_class("₹1,23,45,678") == "small"
    assert stat_size_class("₹1,00,00,00,000") == "tiny"
    c = ctx(seat_count=100000, price_per_seat=10_000_000, requirements=[RequirementRow(requirement="Workstations", seat_equivalent=100000)])
    assert c["cover"]["stats"][1]["value"] == "₹11,80,00,00,00,000"
    assert c["cover"]["stats"][1]["size"] == "tiny"


def test_regards_text_without_contact_details():
    from proposals.compute import _regards_text
    assert _regards_text(company()).startswith("For any clarification on this proposal, call +91")
    c = company().model_copy(update={"phone": "", "email": ""})
    assert _regards_text(c) == "For any clarification on this proposal, please contact Pramod Bellad."
    c = company().model_copy(update={"phone": ""})
    assert "write to salesdirector@nammaoffice.com" in _regards_text(c)


def test_very_long_client_name_uses_smallest_size():
    assert client_size_class("A" * 91) == "s18"
    c = ctx(client_name="Bharat Heavy Electricals Limited Transportation Business Group Southern Region Office " * 1)
    c["cover"]["client_size"] = client_size_class(c["cover"]["client_name"])
    assert 'class="abs client s22"' in render_html(c) or 'class="abs client s18"' in render_html(c)


def test_singular_seat_wording_and_no_page_numbers():
    c = ctx(seat_count=1, requirements=[RequirementRow(requirement="MD Cabin", proposed="1-seater", seat_equivalent=1)])
    assert ("Seat Count", "1 seat") in c["commercials"]["pricing_rows"]
    assert c["annexure"]["total_seats"] == "1 seat"
    assert "seat_bars" not in c["annexure"]
    assert "1 seat ready to occupy" in c["amenities"]["operational_fit"]
    assert "requirement of 1 seat," in c["annexure"]["compliance_text"]
    assert "1 seats" not in str(c)
    assert "page 4" not in str(c["next_steps"]) and "page 2" not in str(c["next_steps"])
    assert "up to 5 hrs/month/seat" in c["amenities"]["included_note"]


def test_blank_signatory_leaves_no_stray_separators():
    c = build_context(
        company=company().model_copy(update={"signatory_name": "", "signatory_title": ""}),
        location_name="X", location=location(), inputs=inputs(), ref_no="R",
    )
    assert c["footer"]["name_title"] == ""
    assert c["next_steps"]["regards_line"] == "NammaOffice"
    c["cover"]["client_size"] = "s36"
    html = render_html(c)
    assert "<b></b>" not in html
    assert '<div class="l1"></div>' in html


def test_whitespace_only_address_is_refused():
    with pytest.raises(ValidationError):
        LocationConfig(short_name="T", address_lines=[" ", ""])


def test_salem_shaped_location_still_fits_five_pages():
    """A long Google Maps URL, twelve amenities and three wordy facilities
    pushed the Amenities page onto a sixth page on production (Salem TIDEL
    NEO, 2026-09-04). Keep that shape at five pages."""
    loc = LocationConfig(
        short_name="Salem",
        address_lines=["NammaOffice, TIDEL NEO, Kullagoundanoor", "Karuppur, Salem, Tamil Nadu 636011"],
        maps_url="https://www.google.com/maps/dir/?api=1&destination=NammaOffice%2C%20TIDEL%20NEO%2C%20Kullagoundanoor%2C%20Karuppur%2C%20Salem%2C%20Tamil%20Nadu%20-%20636%20011",
        operations={"label": "8 AM – 9 PM", "summary": "8 AM to 9 PM × 6 days", "days": "Monday to Saturday", "hours": "8:00 AM to 9:00 PM"},
        amenities=["High-speed Wi-Fi", "Power backup", "Air conditioning", "Cafeteria & pantry", "Printing & scanning", "Free parking",
                   "24/7 security", "Personal locker", "Conference rooms", "Reception & admin", "Ergonomic furniture", "Breakout zone"],
        facilities=[Facility(label="Power backup", value="Uninterrupted power supply with generator backup"),
                    Facility(label="Conference rooms", value="Bookable, AV-equipped"),
                    Facility(label="Parking", value="Dedicated car and two-wheeler parking for members")],
    )
    i = inputs(seat_count=48, price_per_seat=8500, requirements=[
        RequirementRow(requirement="Workstations", proposed="36 seats", seat_equivalent=36),
        RequirementRow(requirement="Conference Room", proposed="8 seats × 1", seat_equivalent=8),
        RequirementRow(requirement="Manager Cabin", proposed="2-seater × 1", seat_equivalent=2),
        RequirementRow(requirement="Store Room", proposed="Equivalent to 2 seats", seat_equivalent=2)])
    try:
        r = render_proposal(company=company(), location_name="TIDEL NEO, Salem", location=loc, inputs=i, ref_no="NO-2026-0002")
    except RendererUnavailable as exc:
        pytest.skip(str(exc))
    assert r.page_count == 5
    assert "Open in Google Maps" in r.html
    # No map uploaded: the slot and its caption are omitted, not drawn empty.
    assert 'class="map"' not in r.html and "Site location" not in r.html


def _png(w: int, h: int) -> bytes:
    """A valid solid-colour PNG, so the map slot is exercised without a fixture file."""
    import struct
    import zlib

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + b"\x9a\xc4\xe0" * w for _ in range(h))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def test_detailed_site_with_sixteen_amenities_still_fits_five_pages():
    """A typical detailed site keeps its map, facilities and amenities together."""
    from proposals.compute import amenities_density
    loc = LocationConfig(
        short_name="Coimbatore",
        address_lines=["Plot 14, Phase II, Tidel Park Annexe, Peelamedu Industrial Estate",
                       "Avinashi Road, near Hope College Junction", "Coimbatore, Tamil Nadu 641004", "Landmark: opposite PSG Tech gate"],
        maps_url="https://maps.app.goo.gl/abc123",
        amenities=["High-speed Wi-Fi & LAN", "Welcoming reception area", "Ergonomic chairs and desks", "Printer & scanner",
                   "Air conditioning & electricity", "24/6 access with housekeeping", "Discussion hall (up to 5 hrs/month/seat)",
                   "Free refreshments & cafeteria", "Uninterrupted power supply (UPS) & backup", "CCTV surveillance & security",
                   "On-site administrative support", "Dedicated lift facilities", "Personal lockers and phone booths",
                   "Visitor management and mail handling", "Biometric access control", "Fire safety and first aid"],
        facilities=[Facility(label=f"Facility number {i}", value="Uninterrupted power supply with generator backup") for i in range(1, 7)],
        operational_fit_extra=["Single-window facility management", "Dedicated community manager on site", "Quarterly facility audits shared with client"],
    )
    assert amenities_density(loc) == "dense"
    assert amenities_density(location()) == "normal"
    try:
        r = render_proposal(company=company(), location_name="Tidel Park Annexe, Coimbatore", location=loc, inputs=inputs(),
                            ref_no="NO-2026-0003", map_image=_png(80, 40), map_mime="image/png")
    except RendererUnavailable as exc:
        pytest.skip(str(exc))
    assert r.page_count == 5, r.page_count


def test_facility_limit_is_preserved():
    with pytest.raises(ValidationError):
        LocationConfig(short_name="T", address_lines=["a"], facilities=[Facility(label=f"f{i}", value="v") for i in range(7)])


# --------------------------------------------------------- amenities catalogue


def test_catalogue_labels_are_cleaned_and_unique():
    from proposals.schemas import AmenityCatalogue
    cat = AmenityCatalogue(amenities=[" Wi-Fi ", "", "Parking", "  "])
    assert cat.amenities == ["Wi-Fi", "Parking"]
    with pytest.raises(ValidationError):
        AmenityCatalogue(amenities=["Wi-Fi", "wi-fi"])
    with pytest.raises(ValidationError):
        AmenityCatalogue(amenities=["x" * 81])
    labels = [f"Amenity {i}" for i in range(501)]
    assert AmenityCatalogue(amenities=labels).amenities == labels
    assert LocationConfig(short_name="T", address_lines=["a"], amenities=labels).amenities == labels
    assert inputs(amenities=labels).amenities == labels


def test_proposal_amenities_override_location_defaults():
    from proposals.compute import effective_amenities
    loc = location()
    assert effective_amenities(loc, inputs()) == loc.amenities
    picked = inputs(amenities=["Free parking", "Phone booths"])
    assert effective_amenities(loc, picked) == ["Free parking", "Phone booths"]
    c = build_context(company=company(), location_name="X", location=loc, inputs=picked, ref_no="R")
    assert c["amenities"]["entries"] == ["Free parking", "Phone booths"]
    with pytest.raises(ValidationError):
        inputs(amenities=["Wi-Fi", "WI-FI"])


def test_density_follows_the_deal_selection():
    from proposals.compute import amenities_density
    loc = location()
    assert amenities_density(loc) == "normal"
    assert amenities_density(loc, [f"Amenity {i}" for i in range(16)]) == "dense"


# ------------------------------------------------------------- page rhythm


def _pages_text(pdf: bytes) -> list[str]:
    import io
    from pypdf import PdfReader
    return [p.extract_text() for p in PdfReader(io.BytesIO(pdf)).pages]


@pytest.mark.parametrize("rows", [1, 6, 12, 13, 30])
def test_no_page_is_near_empty_for_any_annexure_length(rows):
    """Whatever the deal, every page carries real content: no closing card
    stranded alone on a page, no blank trailing page from rounding."""
    reqs = [RequirementRow(requirement=f"Requirement {i}", proposed=f"{i} seats", seat_equivalent=1) for i in range(1, rows)]
    reqs.append(RequirementRow(requirement="Workstations", proposed="rest", seat_equivalent=129 - (rows - 1)))
    try:
        r = render_proposal(company=company(), location_name="PLA Complex, Trichy", location=location(),
                            inputs=inputs(requirements=reqs), ref_no="NO-2026-0009")
    except RendererUnavailable as exc:
        pytest.skip(str(exc))
    pages = _pages_text(r.final_pdf)
    # A long annexure legitimately runs on (30 rows plus 30 bars is three
    # pages); what must never happen is a page with almost nothing on it.
    if rows <= 12:
        assert r.page_count == 5, (rows, r.page_count)
    else:
        assert r.page_count >= 5
    for i, text in enumerate(pages, 1):
        assert len(text.strip()) > 300, f"page {i} is near-empty for {rows} rows: {text[:80]!r}"


def test_short_pages_keep_their_closing_card_at_the_bottom():
    """Bounded pages are pinned to one page tall with the closing card at the
    foot; the annexure pins only while it is short enough to be one page."""
    c = ctx()
    assert c["annexure"]["anchored"] is True
    c["cover"]["client_size"] = "s36"
    html = render_html(c)
    assert html.count('class="sheet anchored"') == 2
    many = ctx(requirements=[RequirementRow(requirement=f"R{i}", seat_equivalent=1) for i in range(1, 13)]
               + [RequirementRow(requirement="Workstations", seat_equivalent=117)])
    assert many["annexure"]["anchored"] is False
