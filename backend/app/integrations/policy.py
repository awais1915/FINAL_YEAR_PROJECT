"""Pure synchronisation policy (no database imports, so it is unit-testable anywhere)."""
from datetime import datetime, timedelta

MIN_INTERVAL_HOURS = 1
KEEP_TYPES = {"internship"}  # strict internship-only policy: graduate / entry-level / experienced / unknown are never kept


def due(src, now: datetime) -> bool:
    """A source is due only if enabled AND the Coordinator marked its terms as reviewed AND its interval elapsed.
    Automated passes never start at minute :00 (Jobicy fair-use guidance: pick a minute between 01 and 59)."""
    if now.minute == 0:
        return False
    return bool(src.enabled and src.permitted and (src.last_run_at is None or now - src.last_run_at >= timedelta(hours=max(src.interval_hours, MIN_INTERVAL_HOURS))))
