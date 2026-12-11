"""Private stdin/stdout adapter. No listener, database access, or user identity.

Schemas, calculations and the print template are copied from ai-coworker.
Next.js owns authentication, authorization, storage and the approval lifecycle.
"""
import base64
import json
import sys

from pydantic import ValidationError
from proposals.schemas import AmenityCatalogue, CompanyProfile, LocationConfig, ProposalInputs, Terms
from proposals.render import render_proposal
from proposals.validation import validation_response


def execute(body):
    if body["action"] == "settings":
        return {
            "company": CompanyProfile.model_validate(body["company"]).model_dump(mode="json"),
            "terms": Terms.model_validate(body["terms"]).model_dump(mode="json"),
            "amenities": AmenityCatalogue(amenities=body["amenities"]).amenities,
        }
    if body["action"] == "location":
        return LocationConfig.model_validate(body["config"]).model_dump(mode="json")
    if body["action"] == "inputs":
        return ProposalInputs.model_validate(body["inputs"]).model_dump(mode="json")
    if body["action"] != "render":
        raise ValueError("Unknown operation")
    result = render_proposal(
        company=CompanyProfile.model_validate(body["company"]),
        location_name=body["location_name"], location=LocationConfig.model_validate(body["location"]),
        inputs=ProposalInputs.model_validate(body["inputs"]), ref_no=body["ref_no"],
        logo=base64.b64decode(body["logo"]) if body.get("logo") else None,
        logo_mime=body.get("logo_mime"),
        map_image=base64.b64decode(body["map_image"]) if body.get("map_image") else None,
        map_mime=body.get("map_mime"),
    )
    return {"final": base64.b64encode(result.final_pdf).decode("ascii"),
            "preview": base64.b64encode(result.preview_pdf).decode("ascii"),
            "sha256": result.sha256, "pages": result.page_count}


try:
    result = execute(json.load(sys.stdin))
    print(json.dumps({"data": result}))
except ValidationError as error:
    print(json.dumps(validation_response(error)))
except Exception as error:
    # Avoid writing document contents to the application log.
    print(json.dumps({"error": "render_failed"}))
    print(type(error).__name__, file=sys.stderr)
