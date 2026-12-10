import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace as NS

from app.integrations.policy import KEEP_TYPES, due

NOW = datetime(2026, 8, 1, 12, 17, tzinfo=timezone.utc)


class Due(unittest.TestCase):
    def test_disabled_or_unpermitted_never_due(self):
        self.assertFalse(due(NS(enabled=False, permitted=True, last_run_at=None, interval_hours=24), NOW))
        self.assertFalse(due(NS(enabled=True, permitted=False, last_run_at=None, interval_hours=24), NOW))

    def test_interval_respected_with_one_hour_floor(self):
        s = NS(enabled=True, permitted=True, last_run_at=NOW - timedelta(hours=30), interval_hours=24)
        self.assertTrue(due(s, NOW))
        s.last_run_at = NOW - timedelta(hours=5)
        self.assertFalse(due(s, NOW))
        s = NS(enabled=True, permitted=True, last_run_at=NOW - timedelta(minutes=30), interval_hours=1)
        self.assertFalse(due(s, NOW))

    def test_never_starts_at_minute_zero(self):
        s = NS(enabled=True, permitted=True, last_run_at=None, interval_hours=1)
        self.assertFalse(due(s, NOW.replace(minute=0)))
        self.assertTrue(due(s, NOW.replace(minute=1)))

    def test_only_internships_kept(self):
        self.assertEqual(KEEP_TYPES, {"internship"})


if __name__ == "__main__":
    unittest.main()
