"""The approval state machine, as pure functions.

Each check returns None when the action is allowed, otherwise a short error
code the router turns into a 403 or 409. Keeping the rules here, with no
database in sight, is what lets the tests enumerate every case.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass

# proposal.status
PENDING = "pending_approval"
APPROVED = "approved"
REJECTED = "rejected"
ARCHIVED = "archived"

# proposal_versions.status
V_PENDING = "pending"
V_APPROVED = "approved"
V_REJECTED = "rejected"
V_SUPERSEDED = "superseded"


@dataclass(frozen=True)
class Actor:
    user_id: uuid.UUID | None
    is_admin: bool  # org admin or super admin: the approver set


def can_view(actor: Actor, created_by: uuid.UUID) -> bool:
    """Members see their own proposals; admins see the org's."""
    return actor.is_admin or actor.user_id == created_by


def regenerate_check(actor: Actor, created_by: uuid.UUID, status: str) -> str | None:
    if status == ARCHIVED:
        return "proposal_archived"
    if not can_view(actor, created_by):
        return "forbidden"
    return None


def decision_check(
    actor: Actor,
    *,
    status: str,
    version_status: str,
    version_is_current: bool,
) -> str | None:
    """Approve or reject the current, still-pending version, as an admin.
    Admins may approve versions they generated themselves (user decision,
    2026-09-04: a small sales desk should not need a second admin). Every
    other combination is refused, in the order a caller would most want to
    hear about."""
    if not actor.is_admin:
        return "approver_required"
    if status == ARCHIVED:
        return "proposal_archived"
    if not version_is_current:
        return "version_superseded"
    if version_status != V_PENDING:
        return "already_decided"
    return None


def download_check(*, version_status: str, version_is_current: bool) -> str | None:
    """The clean PDF leaves the building only for the current, approved version.
    Archiving does not revoke an approval already given."""
    if not version_is_current:
        return "version_superseded"
    if version_status != V_APPROVED:
        return "not_approved"
    return None


def archive_check(actor: Actor, created_by: uuid.UUID, status: str) -> str | None:
    if status == ARCHIVED:
        return "proposal_archived"
    if not can_view(actor, created_by):
        return "forbidden"
    return None


def status_after_decision(approve: bool) -> tuple[str, str]:
    """(proposal.status, version.status) once a decision lands."""
    return (APPROVED, V_APPROVED) if approve else (REJECTED, V_REJECTED)
