"""Status lifecycles (SRS 8.16, Table 30). Pure Python: no database, so rules are unit-testable.

Three-role model: the SRS 'Company' actor is replaced by the Coordinator recording an outcome as
'reported by company' (decision D-002). Transitions are data, so SRS conflicts can be tuned later.
"""
from __future__ import annotations

from enum import Enum


class Actor(str, Enum):
    student = "student"
    supervisor = "supervisor"
    coordinator = "coordinator"
    system = "system"


class ApplicationStatus(str, Enum):
    draft = "draft"
    submitted = "submitted"
    under_review = "under_review"
    forwarded = "forwarded"
    shortlisted = "shortlisted"
    interview_scheduled = "interview_scheduled"
    offer_received = "offer_received"
    offer_accepted = "offer_accepted"
    offer_declined = "offer_declined"
    rejected = "rejected"
    withdrawn = "withdrawn"
    expired = "expired"


class PlacementStatus(str, Enum):
    """Four placement states of SRS Module 6. Assigned Supervisor verifies; Coordinator may officially approve."""
    offer_uploaded = "offer_uploaded"
    verified = "verified"
    officially_approved = "officially_approved"
    cancelled = "cancelled"


A, P = ApplicationStatus, PlacementStatus
_ST, _SU, _CO, _SY = Actor.student, Actor.supervisor, Actor.coordinator, Actor.system

# (from, to) -> actors allowed to trigger it
APPLICATION_TRANSITIONS: dict[tuple[A, A], frozenset[Actor]] = {
    (A.draft, A.submitted): frozenset({_ST}),
    (A.draft, A.withdrawn): frozenset({_ST}),
    (A.submitted, A.forwarded): frozenset({_CO, _SY}),
    (A.submitted, A.under_review): frozenset({_CO, _SY}),
    (A.submitted, A.withdrawn): frozenset({_ST}),
    (A.forwarded, A.shortlisted): frozenset({_CO}),
    (A.forwarded, A.rejected): frozenset({_CO}),
    (A.forwarded, A.withdrawn): frozenset({_ST}),
    (A.forwarded, A.expired): frozenset({_CO, _SY}),
    (A.under_review, A.shortlisted): frozenset({_CO}),
    (A.under_review, A.rejected): frozenset({_CO}),
    (A.under_review, A.withdrawn): frozenset({_ST}),
    (A.under_review, A.expired): frozenset({_CO, _SY}),
    (A.shortlisted, A.interview_scheduled): frozenset({_CO}),
    (A.shortlisted, A.rejected): frozenset({_CO}),
    (A.shortlisted, A.withdrawn): frozenset({_ST}),
    (A.interview_scheduled, A.offer_received): frozenset({_CO}),
    (A.interview_scheduled, A.rejected): frozenset({_CO}),
    (A.interview_scheduled, A.withdrawn): frozenset({_ST}),
    (A.offer_received, A.offer_accepted): frozenset({_ST}),  # student decision only
    (A.offer_received, A.offer_declined): frozenset({_ST}),
    (A.offer_received, A.expired): frozenset({_CO, _SY}),
}
PLACEMENT_TRANSITIONS: dict[tuple[P, P], frozenset[Actor]] = {
    (P.offer_uploaded, P.verified): frozenset({_SU}),
    (P.offer_uploaded, P.cancelled): frozenset({_SU, _CO}),
    (P.verified, P.officially_approved): frozenset({_CO}),
    (P.verified, P.cancelled): frozenset({_CO}),
    (P.officially_approved, P.cancelled): frozenset({_CO}),
}
APPLICATION_TERMINAL = frozenset({A.offer_accepted, A.offer_declined, A.rejected, A.withdrawn, A.expired})


class TransitionError(ValueError):
    pass


def _check(table, current, target, actor: Actor, kind: str) -> None:
    allowed = table.get((current, target))
    if allowed is None:
        raise TransitionError(f"{kind}: {current.value} -> {target.value} is not a valid transition")
    if actor not in allowed:
        raise TransitionError(f"{kind}: {actor.value} may not change {current.value} -> {target.value}")


def check_application_transition(current: A, target: A, actor: Actor) -> None:
    _check(APPLICATION_TRANSITIONS, current, target, actor, "application")


def check_placement_transition(current: P, target: P, actor: Actor) -> None:
    _check(PLACEMENT_TRANSITIONS, current, target, actor, "placement")


def can_start_placement(application: A) -> bool:
    """A placement record may only be created from an accepted offer; an uploaded letter alone is not enough."""
    return application is A.offer_accepted


def allowed_next(current: A, actor: Actor) -> list[A]:
    return [t for (f, t), who in APPLICATION_TRANSITIONS.items() if f is current and actor in who]
