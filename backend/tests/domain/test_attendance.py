from datetime import datetime, timedelta, timezone

from app.domain.attendance import Stay, pkt, stays_text, summarise

T0 = datetime(2026, 12, 4, 5, 0, tzinfo=timezone.utc)   # 10:00 AM PKT
m = lambda n: T0 + timedelta(minutes=n)


def test_absent():
    a = summarise([], T0, m(60))
    assert a.status == "Absent" and a.minutes == 0 and a.percent == 0.0 and a.joins == 0


def test_present_full():
    a = summarise([Stay(m(1), m(60), "ended")], T0, m(60))
    assert a.status == "Present" and a.minutes == 59 and a.rejoins == 0


def test_rejoin_and_late_and_early():
    a = summarise([Stay(m(30), m(40), "dropped"), Stay(m(12), m(20), "dropped"), Stay(m(42), m(45), "left")], T0, m(60))
    assert a.joins == 3 and a.rejoins == 2 and a.first_joined == m(12) and a.last_left == m(45)
    assert a.minutes == 21 and a.percent == 35.0 and a.status == "Late, left early"


def test_clipped_to_meeting_and_removed():
    a = summarise([Stay(T0 - timedelta(minutes=5), m(30), "removed")], T0, m(60))
    assert a.minutes == 30 and a.removed and a.status == "Left early"


def test_pkt_format():
    assert pkt(T0) == "10:00:00 AM" and pkt(T0, True) == "04-Dec-2026 10:00:00 AM"
    assert "Meeting ended" in stays_text([Stay(T0, m(5), "ended")])
