"""Everything the PDF prints that nobody typed verbatim.

Totals, Indian digit grouping, the sentences that restate the numbers, the
annexure rows and discount amounts are all derived here from the three
inputs (company settings, location facts, per-deal inputs). The template only
places strings; it never does arithmetic, so a wrong figure can only come from
one place and that place is unit-tested.
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import re

from .schemas import CompanyProfile, LocationConfig, ProposalInputs

ANNEXURE_ANCHOR_MAX_ROWS = 12

SECTION_LABELS = {
    "commercials": "COMMERCIAL PROPOSAL",
    "amenities": "AMENITIES & LOCATION",
    "annexure": "ANNEXURE",
    "next_steps": "NEXT STEPS",
}


def format_inr(n: int | Decimal) -> str:
    """Indian grouping: 1225500 -> '12,25,500'; 9500 -> '9,500'; 500 -> '500'."""
    amount = Decimal(str(n)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    suffix = f"{abs(amount) % 1:.2f}"[1:] if amount % 1 else ""
    n = int(amount)
    sign = "-" if n < 0 else ""
    s = str(abs(n))
    if len(s) <= 3:
        return sign + s + suffix
    head, tail = s[:-3], s[-3:]
    parts: list[str] = []
    while len(head) > 2:
        parts.insert(0, head[-2:])
        head = head[:-2]
    if head:
        parts.insert(0, head)
    return sign + ",".join(parts) + "," + tail + suffix


def format_long_date(d: date) -> str:
    """24 August 2026 (no zero padding, full month)."""
    return f"{d.day} {d.strftime('%B %Y')}"


def title_words(s: str) -> str:
    """'managed office' -> 'Managed Office'; leaves all-caps tokens alone."""
    return " ".join(w if w.isupper() else w[:1].upper() + w[1:] for w in s.split())


def sentence_words(s: str) -> str:
    """'MD Cabin' -> 'MD cabin'; 'Conference Room' -> 'conference room'."""
    return " ".join(w if (w.isupper() and len(w) > 1) else w.lower() for w in s.split())


def seats(n: int) -> str:
    """'1 seat', '129 seats'."""
    return f"{n} seat" if n == 1 else f"{n} seats"


def join_and(items: list[str]) -> str:
    items = [i for i in items if i]
    if not items:
        return ""
    if len(items) == 1:
        return items[0]
    return ", ".join(items[:-1]) + " and " + items[-1]


def _parking_lines(location: LocationConfig, rate: Decimal, include_extra: bool = True) -> list[str]:
    p = location.parking
    lines: list[str] = []
    if p.bikes_included or p.bike_extra_max:
        line = f"{p.bikes_included} bike parks included"
        if p.bike_extra_max and include_extra:
            line += f" · ₹{format_inr(inclusive(p.bike_extra_rate, rate))} each for up to {p.bike_extra_max} more (inclusive of GST)"
        lines.append(line)
    if p.cars_included or p.car_extra_max:
        line = f"{p.cars_included} car parks included"
        if p.car_extra_max and include_extra:
            line += f" · ₹{format_inr(inclusive(p.car_extra_rate, rate))} each for up to {p.car_extra_max} more (inclusive of GST)"
        lines.append(line)
    return lines or ["Parking as per availability at the site"]


def stat_size_class(value: str) -> str:
    """Cover stat values shrink for long amounts so they stay inside the card."""
    n = len(value)
    if n <= 11:
        return ""
    if n <= 14:
        return "small"
    return "tiny"


def _regards_text(company: CompanyProfile) -> str:
    if company.phone and company.email:
        return (
            f"For any clarification on this proposal, call {company.phone} or write to "
            f"{company.email}."
        )
    if company.phone:
        return f"For any clarification on this proposal, call {company.phone}."
    if company.email:
        return f"For any clarification on this proposal, write to {company.email}."
    who = company.signatory_name or company.legal_name
    return f"For any clarification on this proposal, please contact {who}."


def effective_amenities(location: LocationConfig, inputs: ProposalInputs) -> list[str]:
    """The deal's own selection when the rep made one, else the site's defaults."""
    return list(inputs.amenities) if inputs.amenities is not None else list(location.amenities)


def amenities_density(location: LocationConfig, amenities: list[str] | None = None) -> str:
    """Use compact site details for larger selections or longer site facts.
    Amenity rows paginate independently, without a selection limit."""
    amenities = location.amenities if amenities is None else amenities
    facility_chars = sum(len(f.label) + len(f.value) for f in location.facilities)
    address_chars = sum(len(a) for a in location.address_lines)
    if (
        len(amenities) > 13
        or len(location.facilities) > 4
        or facility_chars > 220
        or address_chars > 140
        or len(location.operational_fit_extra) > 2
    ):
        return "dense"
    return "normal"


def _contact_line(company: CompanyProfile, sep: str = "   |   ") -> str:
    parts = []
    if company.phone:
        parts.append(f"M: {company.phone}")
    if company.email:
        parts.append(f"E: {company.email}")
    if company.website:
        parts.append(f"W: {company.website}")
    return sep.join(parts)


def inclusive(base: int | Decimal, rate: Decimal) -> Decimal:
    base = Decimal(str(base))
    tax = (base * rate / 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return base + tax


def build_context(
    *,
    company: CompanyProfile,
    location_name: str,
    location: LocationConfig,
    inputs: ProposalInputs,
    ref_no: str,
    watermark: bool = False,
    logo_src: str | None = None,
    map_src: str | None = None,
) -> dict:
    """Assemble the full template context. Pure: same inputs, same output."""
    config_type = inputs.configuration_type or location.configuration_type
    workstation = inputs.workstation_size or location.workstation_size
    ops = inputs.operations or location.operations
    # Some centres already include their days in the published hours summary.
    # Preserve that wording once, while retaining days for shorter summaries.
    operations_text = ops.summary
    if ops.days and not re.search(r"(?<!\w)" + re.escape(ops.days) + r"(?!\w)", ops.summary, re.IGNORECASE):
        operations_text = f"{ops.summary} · {ops.days}" if ops.summary else ops.days
    validity = inputs.validity_days
    seat_count = inputs.seat_count
    rate = Decimal(re.match(r"^\s*(\d+(?:\.\d+)?)", inputs.terms.gst).group(1))
    workspace_total = inclusive(seat_count * inputs.price_per_seat, rate)
    addon_totals = {"monthly": Decimal(0), "one_time": Decimal(0), "usage": Decimal(0)}
    addon_rows = []
    period_labels = {"monthly": "Monthly", "one_time": "One-time", "usage": "Usage-based"}
    for addon in inputs.addons:
        quote = addon.quote
        base = (Decimal(str(quote.unit_price)) * Decimal(str(addon.quantity))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        line_total = inclusive(base, rate)
        addon_totals[quote.billing_period] += line_total
        addon_rows.append({
            "name": quote.name, "description": quote.description,
            "quantity": f"{Decimal(str(addon.quantity)).normalize():f}", "unit": quote.unit_label,
            "period": period_labels[quote.billing_period],
            "rate": format_inr(inclusive(Decimal(str(quote.unit_price)), rate)),
            "total": format_inr(line_total),
        })
    total = workspace_total + addon_totals["monthly"]
    seat_price = inclusive(inputs.price_per_seat, rate)
    standard = inputs.standard_price_per_seat
    discount = max(0, standard - inputs.price_per_seat) if standard is not None else 0
    discount_pct = (Decimal(discount) * 100 / standard).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if discount and standard else Decimal(0)
    tax_note = f"Inclusive of {rate.normalize():f}% GST"
    discount_rows = []
    if discount:
        discount_rows = [
            ("Standard Monthly Rate per Seat", f"₹ {format_inr(inclusive(standard, rate))}\n{tax_note}"),
            ("Discount per Seat", f"₹ {format_inr(inclusive(standard, rate) - seat_price)} ({discount_pct.normalize():f}%) per month\n{tax_note}"),
            ("Total Monthly Discount", f"₹ {format_inr(inclusive(seat_count * standard, rate) - workspace_total)}\n{tax_note}"),
        ]
    addon_summary = []
    if inputs.addons:
        addon_summary.append(("Workspace Monthly Cost", f"₹ {format_inr(workspace_total)}\n{tax_note}"))
        addon_summary.append(("Monthly Addons", f"₹ {format_inr(addon_totals['monthly'])}\n{tax_note}"))
    if any(a.quote.billing_period == "one_time" for a in inputs.addons):
        addon_summary.append(("One-time Addons (separate)", f"₹ {format_inr(addon_totals['one_time'])}\n{tax_note}"))
    if any(a.quote.billing_period == "usage" for a in inputs.addons):
        addon_summary.append(("Estimated Usage Charges (separate)", f"₹ {format_inr(addon_totals['usage'])}\n{tax_note}"))
    signatory_parts = [x for x in (company.signatory_name, company.signatory_title) if x]
    client_line = inputs.client_name
    if inputs.client_descriptor:
        client_line = f"{inputs.client_name} – {inputs.client_descriptor}"
    address = ", ".join(location.address_lines)
    fee_label = config_type.lower().replace(" office", "-office")

    annexure_rows = [
        {
            "requirement": r.requirement,
            "proposed": r.proposed or "—",
            "seats": str(r.seat_equivalent) if r.seat_equivalent else "—",
        }
        for r in inputs.requirements
    ]
    included = join_and([sentence_words(r.requirement) for r in inputs.requirements])

    return {
        "watermark": watermark,
        "logo_src": logo_src,
        "map_src": map_src,
        "sections": SECTION_LABELS,
        "company": {
            "brand": company.brand,
            "legal_name": company.legal_name,
            "tagline": company.tagline,
            "gstin": company.gstin,
            "signatory_name": company.signatory_name,
            "signatory_title": company.signatory_title,
            "phone": company.phone,
            "email": company.email,
        },
        "cover": {
            "kicker": "COMMERCIAL SPACE BOOKING PROPOSAL",
            "client_name": inputs.client_name,
            "subtitle": f"{title_words(config_type)} Proposal  ·  {location_name}",
            "stats": [
                {"label": "SEAT COUNT", "value": str(seat_count),
                 "caption": "configured seat" if seat_count == 1 else "configured seats",
                 "size": stat_size_class(str(seat_count))},
                {"label": "COMMERCIAL", "value": f"₹{format_inr(total)}", "caption": f"Per month · {tax_note}",
                 "size": stat_size_class(f"₹{format_inr(total)}")},
                {"label": "OPERATIONS", "value": ops.label, "caption": ops.summary,
                 "size": stat_size_class(ops.label)},
            ],
            "basis": [
                f"Configuration type: {config_type}",
                f"Operational days: {ops.days}",
                f"Timings: {ops.hours}",
                f"Workstation size: {workstation}",
                f"Location: {address}",
            ],
            "prepared_by": f"Prepared by {company.legal_name}"
            + (f"  ·  {company.tagline}" if company.tagline else ""),
            "date_line": (
                f"Ref: {ref_no}   |   Proposal date: {format_long_date(inputs.proposal_date)}"
                f"   |   Valid for {validity} days from the date of issue"
            ),
            "contact_line": _contact_line(company),
            "gst_line": f"GST: {company.gstin}" if company.gstin else "",
        },
        "commercials": {
            "title": "Commercials & Terms",
            "subtitle": f"Pricing and contractual terms for the proposed {fee_label} configuration",
            "pricing_rows": [
                ("Client Name", client_line),
                ("Configuration Type", config_type),
                ("Operations", operations_text),
                ("Workstation Size", workstation),
                ("Seat Count", seats(seat_count)),
                ("Monthly Cost per Seat", f"₹ {format_inr(seat_price)} per month\n{tax_note}"),
                *discount_rows,
                *addon_summary,
                ("Total Monthly Cost", f"₹ {format_inr(total)} per month\n{tax_note}"),
            ],
            "terms_rows": [
                ("Lock-in Period", inputs.terms.lock_in),
                ("Agreement Period", inputs.terms.agreement_period),
                ("Security Deposit", inputs.terms.security_deposit),
                ("GST", f"{rate.normalize():f}% included in the prices shown"),
                ("Payment Terms", inputs.terms.payment_terms),
                ("Invoice Generation Date", inputs.terms.invoice_date),
                ("Payment Due Date", inputs.terms.payment_due),
                ("Yearly Escalation", inputs.terms.escalation),
            ],
            "basis_text": (
                "Commercial value and timelines are presented as per the client requirement "
                f"shared for {seats(seat_count)} configured. Rates are inclusive of GST and "
                "subject to the escalation stated above."
            ),
            "validity_text": (
                f"This proposal is valid for {validity} days from the date of issue. Allocation "
                "is confirmed only on receipt of the signed agreement and security deposit."
            ),
        },
        "addons": {
            "rows": addon_rows, "tax_note": tax_note,
            "monthly": format_inr(addon_totals["monthly"]),
            "one_time": format_inr(addon_totals["one_time"]),
            "usage": format_inr(addon_totals["usage"]),
        },
        "amenities": {
            "density": amenities_density(location, effective_amenities(location, inputs)),
            "title": "Amenities & Location",
            "subtitle": f"Inclusions and site details for the proposed {fee_label} configuration",
            "entries": effective_amenities(location, inputs),
            "notes": inputs.amenity_notes,
            "facilities": [{"label": f.label, "value": f.value} for f in location.facilities],
            "parking_lines": _parking_lines(location, rate, not any(a.quote.category.lower() == "parking" for a in inputs.addons)),
            "address_lines": list(location.address_lines),
            "maps_url": location.maps_url,
            "map_caption": location.map_caption,
            "operational_fit": [
                f"{config_type} configuration",
                f"{ops.summary} operations",
                f"{seats(seat_count)} ready to occupy",
                *location.operational_fit_extra,
            ],
            "included_note": (
                f"All amenities listed above are part of the {fee_label} fee within their stated "
                f"allowances. Discussion-hall allowance: {location.discussion_hall_allowance}. "
                "Premium addons and usage beyond these allowances are charged "
                "separately as quoted. Unquoted additional services require a separate agreement."
            ),
        },
        "annexure": {
            # Up to this many requirement rows the annexure is one page and its
            # closing card is pinned to the bottom; beyond it the table may run
            # onto a second page, so the page stays in flow.
            "anchored": len(inputs.requirements) <= ANNEXURE_ANCHOR_MAX_ROWS,
            "title": "Configuration & Compliance",
            "subtitle": f"Client requirement mapped against the proposed {fee_label} configuration",
            "rows": annexure_rows,
            "total_label": "Total Configured Capacity",
            "total_seats": seats(seat_count),
            "fixed_rows": [
                ("Workstation Size", workstation),
                ("Operations", operations_text),
            ],
            "compliance_text": (
                f"The proposed configuration meets the stated requirement of {seats(seat_count)}, "
                f"including the seat equivalents assigned to {included}."
            ),
        },
        "next_steps": {
            "title": "Next Steps & Acceptance",
            "subtitle": "Onboarding sequence and confirmation of the commercial terms set out in this proposal",
            "steps": [
                (
                    "Confirm the configuration",
                    "Client confirms seat count, cabin mix, selected addons and any layout changes "
                    "against the agreed workspace configuration.",
                ),
                (
                    "Issue and sign the agreement",
                    f"{company.legal_name} issues the leave-and-licence agreement reflecting the "
                    "commercials and terms set out in this proposal, for execution by both parties.",
                ),
                (
                    "Security deposit and first invoice",
                    f"Security deposit ({inputs.terms.security_deposit}) and the first month's "
                    "invoice are settled ahead of handover.",
                ),
                (
                    "Fit-out and handover",
                    "Workstations, cabins, network and access control are readied; keys, access "
                    "cards and the facility SPOC are handed over on the agreed occupation date.",
                ),
            ],
            "for_company": f"For {company.legal_name}",
            "for_client": f"For {inputs.client_name}",
            "regards_line": " · ".join(signatory_parts) or company.legal_name,
            "regards_text": _regards_text(company),
        },
        "footer": {
            "name_title": "   |   ".join(signatory_parts),
            "tagline": company.tagline,
            "gst_line": f"GST: {company.gstin}" if company.gstin else "",
            "contact_line": _contact_line(company),
        },
    }
