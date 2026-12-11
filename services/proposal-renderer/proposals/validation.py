"""Public validation messages. Never expose schema syntax or submitted values."""
from pydantic import ValidationError


LABELS = {
    "legal_name": "Company name", "brand_name": "Brand name", "tagline": "Tagline",
    "gstin": "GSTIN", "phone": "Phone", "email": "Email", "website": "Website",
    "signatory_name": "Signatory name", "signatory_title": "Signatory title",
    "ref_prefix": "Reference prefix", "validity_days": "Validity in days",
    "client_name": "Client name", "client_descriptor": "Client descriptor",
    "default_seat_rate": "Default monthly seat rate", "standard_price_per_seat": "Standard monthly seat rate",
    "seat_count": "Seat count", "price_per_seat": "Monthly cost per seat",
    "proposal_date": "Proposal date", "configuration_type": "Configuration type",
    "workstation_size": "Workstation size", "short_name": "Short name",
    "address_lines": "Address lines", "maps_url": "Google Maps link", "map_caption": "Map caption",
    "amenities": "Amenities", "facilities": "Site facilities", "operational_fit_extra": "Extra operational-fit lines",
    "discussion_hall_allowance": "Discussion hall allowance", "requirements": "Space requirements",
    "requirement": "Requirement", "proposed": "Proposed configuration", "seat_equivalent": "Seat equivalent",
    "bikes_included": "Bike parks included", "bike_extra_rate": "Extra bike rate",
    "bike_extra_max": "Extra bikes available", "cars_included": "Car parks included",
    "car_extra_rate": "Extra car rate", "car_extra_max": "Extra cars available",
    "lock_in": "Lock-in period", "agreement_period": "Agreement period", "security_deposit": "Security deposit",
    "gst": "GST", "payment_terms": "Payment terms", "invoice_date": "Invoice generation date",
    "payment_due": "Payment due date", "escalation": "Yearly escalation", "terms": "Terms and conditions",
    "label": "Label", "value": "Value", "summary": "Operations summary", "days": "Operational days", "hours": "Timings",
}
PREFIXES = {"CompanyProfile": "company", "Terms": "terms", "LocationConfig": "config", "ProposalInputs": "inputs"}


def validation_response(error: ValidationError) -> dict:
    fields: dict[str, list[str]] = {}
    for issue in error.errors(include_url=False, include_context=True, include_input=False):
        loc, kind, context = issue["loc"], issue["type"], issue.get("ctx", {})
        field = loc[-1] if loc else "requirements"
        label = LABELS.get(field, "This field")
        if "requirements" in loc and len(loc) > 1 and isinstance(loc[1], int):
            label = f"{label} (row {loc[1] + 1})"
        elif "facilities" in loc and len(loc) > 1 and isinstance(loc[1], int):
            label = f"Site facility {loc[1] + 1} {label.lower()}"
        if kind == "string_pattern_mismatch" and field == "ref_prefix":
            message = "Use 1 to 6 capital letters or digits, for example NO."
        elif kind in ("int_from_float", "int_parsing", "int_type", "finite_number"):
            message = "Enter a whole number."
        elif kind == "greater_than_equal":
            message = f"Enter {context['ge']:,} or more."
        elif kind == "less_than_equal":
            message = f"Enter {context['le']:,} or less."
        elif kind == "string_too_long":
            message = f"Use {context['max_length']} characters or fewer."
        elif kind in ("string_too_short", "missing"):
            message = "This field is required."
        elif kind == "too_long":
            message = f"Use at most {context['max_length']} entries."
        elif kind == "too_short":
            message = f"Add at least {context['min_length']} entry."
        elif kind.startswith("date_"):
            message = "Choose a valid date."
        elif kind == "extra_forbidden":
            message = "This saved field is no longer supported. Reload the form and try again."
        elif kind == "value_error":
            reason = str(context.get("error", ""))
            if field == "gst":
                message = "Enter a GST percentage between 0% and 100%, for example 18%."
            elif field == "maps_url":
                message = "Use a link starting with http:// or https://."
            elif reason.startswith("seat equivalents add up to"):
                message = "The seat equivalents must add up to the proposed seat count."
            elif reason == "line too long":
                message = "Use 200 characters or fewer on each line."
            elif reason.startswith("at least one non-blank"):
                message = "Add at least one address line."
            elif reason.startswith("duplicate "):
                message = "Remove duplicate entries."
            elif "label too long" in reason:
                message = "Use 80 characters or fewer for each label."
            elif reason.startswith("at most "):
                message = f"Use {reason}."
            else:
                message = "Check this value and try again."
        else:
            message = "Enter a valid value."
        prefix = PREFIXES.get(error.title, "")
        path = ".".join(str(part) for part in ([prefix] if prefix else []) + list(loc or ("requirements",)))
        fields.setdefault(path, []).append(f"{label}: {message}")
    return {"error": "validation", "message": next(iter(fields.values()))[0], "fieldErrors": fields}
