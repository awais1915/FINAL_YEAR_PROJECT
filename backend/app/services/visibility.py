"""What students may see: the single SQL definition shared by the listing, recommendations and apply endpoints.

An opportunity is student-visible only when ALL hold: Coordinator published it, its 6-8 week duration is verified,
its deadline has not passed and (for automatically synchronised records without a deadline) it was re-seen by its
source recently. Ordering favours Islamabad/Rawalpindi, then other Pakistani cities, then international remote.
"""
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import and_, case, func, or_

from app.core.config import settings
from app.domain.internship_policy import MAX_WEEKS, MIN_WEEKS, VERIFIED
from app.models import Opportunity

EXTERNAL_SOURCES = ("jobicy", "jooble", "org_api")
_T0 = ("islamabad", "rawalpindi")
_T1 = ("pakistan", "lahore", "karachi", "peshawar", "faisalabad", "multan", "quetta", "sialkot", "gujranwala",
       "abbottabad", "bahawalpur", "sargodha", "gujrat", "sukkur", "mardan", "wah cantt", "murree", "taxila")


def student_visible_clause(today: date | None = None):
    today = today or date.today()
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.external_max_age_days)
    return and_(
        Opportunity.status == "published",
        Opportunity.duration_status == VERIFIED,
        Opportunity.duration_weeks.between(MIN_WEEKS, MAX_WEEKS),
        or_(Opportunity.application_deadline.is_(None), Opportunity.application_deadline >= today),
        or_(Opportunity.source_name.not_in(EXTERNAL_SOURCES), Opportunity.application_deadline.is_not(None),
            Opportunity.last_verified_at.is_(None), Opportunity.last_verified_at >= cutoff),
    )


def location_rank():
    """0 = Islamabad/Rawalpindi, 1 = other Pakistan, 2 = everything else (e.g. international remote)."""
    loc = func.lower(func.coalesce(Opportunity.location, ""))
    return case(
        (or_(*[loc.like(f"%{c}%") for c in _T0]), 0),
        (or_(*[loc.like(f"%{c}%") for c in _T1]), 1),
        else_=2,
    )
