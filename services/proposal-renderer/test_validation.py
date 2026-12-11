"""Validation seen by people using the API, independent of a database or mail."""
import json
import subprocess
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

from proposals.schemas import CompanyProfile, LocationConfig, ProposalInputs
from proposals.validation import validation_response


def invalid(model, body):
    with pytest.raises(ValidationError) as raised:
        model.model_validate(body)
    return validation_response(raised.value)


def inputs():
    return {"client_name": "Fictional verification", "seat_count": 2, "price_per_seat": 0,
            "terms": {}, "requirements": [{"requirement": "Workstations", "seat_equivalent": 2}],
            "proposal_date": "2026-10-06"}


def test_reference_prefix_is_actionable_without_schema_or_private_value():
    result = invalid(CompanyProfile, {"legal_name": "Test", "ref_prefix": "PRIVATE-$-VALUE"})
    assert result["message"] == "Reference prefix: Use 1 to 6 capital letters or digits, for example NO."
    assert list(result["fieldErrors"]) == ["company.ref_prefix"]
    assert "PRIVATE" not in json.dumps(result)
    assert "pattern" not in json.dumps(result)
    assert "^[" not in json.dumps(result)


@pytest.mark.parametrize("price,message", [(0.5, "Enter a whole number."), (-1, "Enter 0 or more."),
                                          (10000001, "Enter 10,000,000 or less.")])
def test_price_boundaries_explain_the_real_constraint(price, message):
    result = invalid(ProposalInputs, {**inputs(), "price_per_seat": price})
    assert result["fieldErrors"]["inputs.price_per_seat"] == [f"Monthly cost per seat: {message}"]


def test_zero_and_upper_price_boundary_are_valid():
    assert ProposalInputs.model_validate(inputs()).price_per_seat == 0
    assert ProposalInputs.model_validate({**inputs(), "price_per_seat": 10000000}).price_per_seat == 10000000


def test_nested_parking_and_row_errors_have_human_context():
    result = invalid(LocationConfig, {"short_name": "Site", "address_lines": ["Test address"],
                                     "parking": {"bike_extra_rate": 1000001}})
    assert result["fieldErrors"]["config.parking.bike_extra_rate"] == ["Extra bike rate: Enter 1,000,000 or less."]
    result = invalid(ProposalInputs, {**inputs(), "requirements": [{"requirement": "", "seat_equivalent": 0.5}]})
    assert result["fieldErrors"]["inputs.requirements.0.requirement"] == ["Requirement (row 1): This field is required."]
    assert result["fieldErrors"]["inputs.requirements.0.seat_equivalent"] == ["Seat equivalent (row 1): Enter a whole number."]


def test_custom_errors_omit_input_contents_and_internal_field_names():
    location = {"short_name": "Site", "address_lines": ["Test address"]}
    result = invalid(LocationConfig, {**location, "maps_url": "private:token"})
    assert result["message"] == "Google Maps link: Use a link starting with http:// or https://."
    result = invalid(LocationConfig, {**location, "amenities": ["Confidential item", "confidential item"]})
    assert result["message"] == "Amenities: Remove duplicate entries."
    assert "Confidential" not in json.dumps(result)
    result = invalid(ProposalInputs, {**inputs(), "seat_count": 3})
    assert result["message"] == "Space requirements: The seat equivalents must add up to the proposed seat count."


def test_cli_serializes_contextual_field_errors():
    process = subprocess.run([sys.executable, str(Path(__file__).with_name("cli.py"))],
                             input=json.dumps({"action": "settings", "company": {"legal_name": "Test", "ref_prefix": "$"},
                                               "terms": {}, "amenities": []}), text=True, capture_output=True, check=True)
    result = json.loads(process.stdout)
    assert result["error"] == "validation"
    assert "company.ref_prefix" in result["fieldErrors"]
    assert process.stderr == ""
