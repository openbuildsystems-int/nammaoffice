"""Pydantic contracts for settings, locations and per-proposal inputs.

Stored as JSONB, so every read goes back through these models: a row that no
longer validates (after a schema change, or a hand edit) fails loudly at the
API instead of rendering a PDF with a hole in it.
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
import re

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator



class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CompanyProfile(Strict):
    legal_name: str = Field(min_length=1, max_length=120)
    brand_name: str = Field(default="", max_length=60)
    tagline: str = Field(default="", max_length=160)
    gstin: str = Field(default="", max_length=20)
    phone: str = Field(default="", max_length=40)
    email: str = Field(default="", max_length=120)
    website: str = Field(default="", max_length=120)
    signatory_name: str = Field(default="", max_length=80)
    signatory_title: str = Field(default="", max_length=120)
    ref_prefix: str = Field(default="NO", pattern=r"^[A-Z0-9]{1,6}$")
    validity_days: int = Field(default=30, ge=1, le=365)

    @property
    def brand(self) -> str:
        return self.brand_name or self.legal_name.upper()


class Terms(Strict):
    @field_validator("gst")
    @classmethod
    def _gst_rate(cls, value: str) -> str:
        match = re.match(r"^\s*(\d{1,3}(?:\.\d{1,2})?)\s*%(?!.*%)", value)
        if not match or float(match.group(1)) > 100:
            raise ValueError("Enter a GST percentage between 0% and 100%, for example 18%.")
        return value

    lock_in: str = Field(default="3 Years", max_length=60)
    agreement_period: str = Field(default="5 Years", max_length=60)
    security_deposit: str = Field(default="06 Months", max_length=60)
    gst: str = Field(default="18% applicable on all charges", max_length=100)
    payment_terms: str = Field(default="Prepaid", max_length=60)
    invoice_date: str = Field(default="20th of every month", max_length=60)
    payment_due: str = Field(default="5th of every month", max_length=60)
    escalation: str = Field(default="5% per annum", max_length=60)


def _clean_labels(v: list[str], *, what: str) -> list[str]:
    """Trim, drop blanks, refuse duplicates (case-insensitive) and over-long
    labels; keep order."""
    out: list[str] = []
    seen: set[str] = set()
    for raw in v:
        label = (raw or "").strip()
        if not label:
            continue
        if len(label) > 80:
            raise ValueError(f"{what} label too long: {label[:30]}…")
        key = label.casefold()
        if key in seen:
            raise ValueError(f"duplicate {what}: {label}")
        seen.add(key)
        out.append(label)
    return out


class AmenityCatalogue(Strict):
    """The org's master list. Labels are the identity: locations and proposals
    store the label, so edits here never rewrite an existing document."""
    amenities: list[str] = Field(default_factory=list)

    @field_validator("amenities")
    @classmethod
    def _labels(cls, v: list[str]) -> list[str]:
        return _clean_labels(v, what="amenities")


class Operations(Strict):
    label: str = Field(default="24 × 6", max_length=20)
    summary: str = Field(default="24 hours × 6 days", max_length=60)
    days: str = Field(default="Monday to Saturday", max_length=60)
    hours: str = Field(default="24 hrs", max_length=40)


class Parking(Strict):
    bikes_included: int = Field(default=0, ge=0, le=100000)
    bike_extra_rate: int = Field(default=0, ge=0, le=1000000)
    bike_extra_max: int = Field(default=0, ge=0, le=100000)
    cars_included: int = Field(default=0, ge=0, le=100000)
    car_extra_rate: int = Field(default=0, ge=0, le=1000000)
    car_extra_max: int = Field(default=0, ge=0, le=100000)


class Facility(Strict):
    label: str = Field(min_length=1, max_length=60)
    value: str = Field(min_length=1, max_length=160)

Money = Annotated[float, Field(ge=0, le=10_000_000, allow_inf_nan=False, strict=True)]
AmenityNotes = dict[Annotated[str, Field(min_length=1, max_length=80)], Annotated[str, Field(max_length=1000)]]


class LocationAddon(Strict):
    addon_id: str = Field(pattern=r"^[0-9a-fA-F-]{36}$")
    price_override: Money | None = None

    @field_validator("price_override")
    @classmethod
    def _paise(cls, value: float | None) -> float | None:
        if value is not None and Decimal(str(value)) % Decimal("0.01"):
            raise ValueError("price must have at most two decimal places")
        return value


class AddonQuote(Strict):
    name: str = Field(min_length=2, max_length=100)
    category: str = Field(default="", max_length=80)
    description: str = Field(default="", max_length=1000)
    unit_label: str = Field(min_length=1, max_length=40)
    billing_period: Literal["monthly", "one_time", "usage"]
    unit_price: Money
    inherited_price: Money | None = None
    price_source: Literal["catalogue", "location", "proposal"]

    @field_validator("unit_price", "inherited_price")
    @classmethod
    def _paise(cls, value: float | None) -> float | None:
        return LocationAddon._paise(value)


class ProposalAddon(LocationAddon):
    quantity: float = Field(ge=0.001, le=100000, strict=True, allow_inf_nan=False)
    expected_revision: str | None = Field(default=None, max_length=100)
    quote: AddonQuote

    @field_validator("quantity")
    @classmethod
    def _quantity_precision(cls, value: float) -> float:
        if Decimal(str(value)) % Decimal("0.001"):
            raise ValueError("quantity must have at most three decimal places")
        return value


class LocationConfig(Strict):
    default_seat_rate: int | None = Field(default=None, ge=0, le=10_000_000)
    terms: Terms | None = None
    short_name: str = Field(min_length=1, max_length=40)
    address_lines: list[str] = Field(min_length=1, max_length=4)
    maps_url: str = Field(default="", max_length=300)
    map_caption: str = Field(default="Site location · Google Maps", max_length=80)
    operations: Operations = Field(default_factory=Operations)
    configuration_type: str = Field(default="Managed office", max_length=60)
    workstation_size: str = Field(default="4 ft × 2 ft", max_length=40)
    # The PDF continues onto additional pages for longer lists.
    amenities: list[str] = Field(default_factory=list)
    amenity_notes: AmenityNotes = Field(default_factory=dict)
    addons: list[LocationAddon] = Field(default_factory=list)
    # UPS capacity, DG backup, lifts, and anything else worth stating per site.
    facilities: list[Facility] = Field(default_factory=list, max_length=6)
    parking: Parking = Field(default_factory=Parking)
    discussion_hall_allowance: str = Field(default="up to 5 hrs/month/seat", max_length=80)
    operational_fit_extra: list[str] = Field(
        default_factory=lambda: ["Single-window facility management"], max_length=3
    )

    @field_validator("address_lines", "operational_fit_extra")
    @classmethod
    def _no_blank_lines(cls, v: list[str], info: ValidationInfo) -> list[str]:
        cleaned = [s.strip() for s in v if s and s.strip()]
        if any(len(s) > 200 for s in cleaned):
            raise ValueError("line too long")
        if info.field_name == "address_lines" and not cleaned:
            raise ValueError("at least one non-blank address line is required")
        return cleaned

    @field_validator("amenities")
    @classmethod
    def _amenity_labels(cls, v: list[str]) -> list[str]:
        return _clean_labels(v, what="amenities")

    @field_validator("maps_url")
    @classmethod
    def _http_only(cls, v: str) -> str:
        if v and not (v.startswith("https://") or v.startswith("http://")):
            raise ValueError("maps_url must be an http(s) link")
        return v


class RequirementRow(Strict):
    requirement: str = Field(min_length=1, max_length=80)
    proposed: str = Field(default="", max_length=140)
    seat_equivalent: int = Field(ge=0, le=100000)


class ProposalInputs(Strict):
    standard_price_per_seat: int | None = Field(default=None, ge=0, le=10_000_000)
    client_name: str = Field(min_length=1, max_length=120)
    client_descriptor: str = Field(default="", max_length=80)
    seat_count: int = Field(ge=1, le=100000)
    price_per_seat: int = Field(ge=0, le=10_000_000)
    configuration_type: str = Field(default="", max_length=60)
    workstation_size: str = Field(default="", max_length=40)
    operations: Operations | None = None
    # The amenities printed for this deal. None means the location's defaults;
    # a list is the rep's own selection from the catalogue (stored as labels).
    amenities: list[str] | None = None
    amenity_notes: AmenityNotes = Field(default_factory=dict)
    addons: list[ProposalAddon] = Field(default_factory=list)
    terms: Terms
    requirements: list[RequirementRow] = Field(min_length=1, max_length=30)
    proposal_date: date
    validity_days: int = Field(default=30, ge=1, le=365)

    @field_validator("amenities")
    @classmethod
    def _proposal_amenities(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        return _clean_labels(v, what="amenities")

    @model_validator(mode="after")
    def _seats_add_up(self) -> "ProposalInputs":
        if len({a.addon_id for a in self.addons}) != len(self.addons):
            raise ValueError("select each addon only once")
        total = sum(r.seat_equivalent for r in self.requirements)
        if total != self.seat_count:
            raise ValueError(
                f"seat equivalents add up to {total}, not the {self.seat_count} seats proposed"
            )
        return self
