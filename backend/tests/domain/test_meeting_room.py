import io
import json
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone

import jwt

from app.core.runtime_checks import DEFAULT_JWT_SECRET, runtime_problems
from app.domain.meeting_room import (JoinDecision, MeetingRuleError, can_host_start, check_transition, decide_join, livekit_permissions,
                                     new_room_name, valid_chat_body, valid_room_name)
from app.integrations.livekit import LiveKitError, LiveKitNotConfigured, RoomService, admin_token, participant_token

UTC = timezone.utc
KEY, SECRET = "devkey", "s" * 40


def join(**kw):
    base = dict(is_host=False, is_invited=True, participant_status="invited", meeting_status="live", locked=False, waiting_room=True, still_assigned=True)
    base.update(kw)
    return decide_join(**base)


class JoinPolicy(unittest.TestCase):
    def test_host_needs_live_meeting(self):
        self.assertEqual(join(is_host=True, is_invited=False, participant_status=None).outcome, "allow")
        self.assertEqual(join(is_host=True, is_invited=False, participant_status=None, meeting_status="scheduled").reason, "not_started")

    def test_uninvited_user_denied_even_if_room_is_open(self):
        d = join(is_invited=False, participant_status=None, waiting_room=False)
        self.assertEqual((d.outcome, d.reason), ("deny", "not_invited"))

    def test_student_cannot_join_before_host_starts(self):
        self.assertEqual(join(meeting_status="scheduled").reason, "not_started")

    def test_waiting_room_then_admitted(self):
        self.assertEqual(join().outcome, "wait")
        self.assertEqual(join(participant_status="admitted").outcome, "allow")

    def test_no_waiting_room_allows_directly(self):
        self.assertEqual(join(waiting_room=False).outcome, "allow")

    def test_locked_blocks_new_but_not_admitted(self):
        self.assertEqual(join(locked=True).reason, "locked")
        self.assertEqual(join(locked=True, participant_status="admitted").outcome, "allow")

    def test_removed_and_denied_stay_out(self):
        self.assertEqual(join(participant_status="removed", waiting_room=False).reason, "removed")
        self.assertEqual(join(participant_status="denied").reason, "denied")

    def test_ended_and_cancelled_always_denied(self):
        for st in ("ended", "cancelled"):
            self.assertEqual(join(meeting_status=st, is_host=True).outcome, "deny")
            self.assertEqual(join(meeting_status=st, participant_status="admitted").outcome, "deny")

    def test_assignment_change_blocks_student(self):
        self.assertEqual(join(still_assigned=False, participant_status="admitted").reason, "assignment_changed")

    def test_decision_type(self):
        self.assertIsInstance(join(), JoinDecision)


class Lifecycle(unittest.TestCase):
    def test_transitions(self):
        check_transition("scheduled", "live", True)
        check_transition("live", "ended", True)
        for cur, tgt in (("ended", "live"), ("cancelled", "live"), ("scheduled", "ended"), ("live", "cancelled")):
            with self.assertRaises(MeetingRuleError):
                check_transition(cur, tgt, True)
        with self.assertRaises(MeetingRuleError):
            check_transition("live", "ended", False)   # a participant cannot end the room for everyone

    def test_start_window(self):
        sched = datetime(2026, 9, 1, 10, tzinfo=UTC)
        self.assertFalse(can_host_start(sched - timedelta(minutes=30), sched, 30))
        self.assertTrue(can_host_start(sched - timedelta(minutes=10), sched, 30))
        self.assertTrue(can_host_start(sched + timedelta(minutes=60), sched, 30))
        self.assertFalse(can_host_start(sched + timedelta(hours=5), sched, 30))
        with self.assertRaises(ValueError):
            can_host_start(datetime(2026, 9, 1, 10), sched, 30)

    def test_room_names(self):
        n = new_room_name(42)
        self.assertTrue(valid_room_name(n))
        self.assertNotEqual(n, new_room_name(42))
        for bad in ("", "42", "m42", "../etc", "m42-ZZZ", "m42-" + "a" * 11):
            self.assertFalse(valid_room_name(bad), bad)

    def test_chat_body(self):
        self.assertEqual(valid_chat_body("  hi "), "hi")
        for bad in ("", "   ", "x" * 2001):
            with self.assertRaises(MeetingRuleError):
                valid_chat_body(bad)

    def test_screen_share_permission(self):
        self.assertNotIn("screen_share", livekit_permissions(is_host=False, allow_screen_share=False)["can_publish_sources"])
        self.assertIn("screen_share", livekit_permissions(is_host=False, allow_screen_share=True)["can_publish_sources"])
        self.assertIn("screen_share", livekit_permissions(is_host=True, allow_screen_share=False)["can_publish_sources"])


class Tokens(unittest.TestCase):
    def test_participant_token_claims(self):
        perms = livekit_permissions(is_host=False, allow_screen_share=False)
        tok = participant_token(api_key=KEY, api_secret=SECRET, identity="u7", name="Ayesha", room="m1-abcdef123456", permissions=perms, ttl_seconds=600, now=1_000_000)
        c = jwt.decode(tok, SECRET, algorithms=["HS256"], options={"verify_exp": False, "verify_nbf": False})
        self.assertEqual((c["iss"], c["sub"], c["name"]), (KEY, "u7", "Ayesha"))
        self.assertEqual(c["exp"], 1_000_600)
        v = c["video"]
        self.assertEqual((v["room"], v["roomJoin"], v["roomAdmin"]), ("m1-abcdef123456", True, False))
        self.assertNotIn("screen_share", v["canPublishSources"])
        self.assertNotIn(SECRET, tok)                      # the secret is never inside the token
        with self.assertRaises(jwt.InvalidSignatureError):
            jwt.decode(tok, "w" * 40, algorithms=["HS256"], options={"verify_exp": False, "verify_nbf": False})

    def test_ttl_is_clamped_and_expiry_enforced(self):
        tok = participant_token(api_key=KEY, api_secret=SECRET, identity="u1", name="x", room="r", permissions={}, ttl_seconds=10**9, now=0)
        self.assertLessEqual(jwt.decode(tok, SECRET, algorithms=["HS256"], options={"verify_exp": False, "verify_nbf": False})["exp"], 6 * 3600)
        old = participant_token(api_key=KEY, api_secret=SECRET, identity="u1", name="x", room="r", permissions={}, ttl_seconds=60, now=1000)
        with self.assertRaises(jwt.ExpiredSignatureError):
            jwt.decode(old, SECRET, algorithms=["HS256"])  # expired tokens are rejected

    def test_not_configured(self):
        with self.assertRaises(LiveKitNotConfigured):
            participant_token(api_key="", api_secret="", identity="u", name="n", room="r", permissions={})
        with self.assertRaises(LiveKitNotConfigured):
            admin_token(api_key=KEY, api_secret="", room="r")
        with self.assertRaises(LiveKitNotConfigured):
            RoomService("", KEY, SECRET)


class FakeResp:
    def __init__(self, data): self.data = json.dumps(data).encode()
    def read(self): return self.data
    def __enter__(self): return self
    def __exit__(self, *a): return False


class Moderation(unittest.TestCase):
    def service(self, handler):
        calls = []
        def opener(req, timeout):
            calls.append((req.full_url, json.loads(req.data.decode()), req.headers))
            return handler(req)
        return RoomService("http://lk:7880", KEY, SECRET, opener=opener), calls

    def test_remove_uses_admin_token_and_correct_endpoint(self):
        svc, calls = self.service(lambda r: FakeResp({}))
        svc.remove_participant("room1", "u9")
        url, body, headers = calls[0]
        self.assertTrue(url.endswith("/twirp/livekit.RoomService/RemoveParticipant"))
        self.assertEqual(body, {"room": "room1", "identity": "u9"})
        claims = jwt.decode(headers["Authorization"].split()[1], SECRET, algorithms=["HS256"], options={"verify_exp": False, "verify_nbf": False})
        self.assertTrue(claims["video"]["roomAdmin"])

    def test_mute_only_target_audio_tracks(self):
        listing = {"participants": [{"identity": "u1", "tracks": [{"sid": "TR1", "type": "AUDIO"}, {"sid": "TR2", "type": "VIDEO"}]},
                                    {"identity": "u2", "tracks": [{"sid": "TR3", "type": "AUDIO"}]}]}
        svc, calls = self.service(lambda r: FakeResp(listing if r.full_url.endswith("ListParticipants") else {}))
        self.assertEqual(svc.mute_participant("room1", "u1"), 1)
        mutes = [c[1] for c in calls if c[0].endswith("MutePublishedTrack")]
        self.assertEqual(mutes, [{"room": "room1", "identity": "u1", "track_sid": "TR1", "muted": True}])

    def test_errors_are_safe(self):
        def boom(r): raise urllib.error.URLError("secret-host-detail")
        svc, _ = self.service(boom)
        with self.assertRaises(LiveKitError) as cm:
            svc.delete_room("r")
        self.assertNotIn("secret-host-detail", str(cm.exception))
        def gone(r): raise urllib.error.HTTPError("u", 404, "nf", {}, io.BytesIO())
        svc, _ = self.service(gone)
        svc.delete_room("r")        # already gone is fine
        def bad(r): raise urllib.error.HTTPError("u", 500, "e", {}, io.BytesIO())
        svc, _ = self.service(bad)
        with self.assertRaises(LiveKitError):
            svc.remove_participant("r", "u")


class RuntimeChecks(unittest.TestCase):
    ok = dict(env="production", auth_mode="microsoft", demo_staging=False, microsoft_configured=True, jwt_secret="r" * 48,
              cors_origins="https://app.example.edu", postgres_password="Str0ng-Passw0rd!")

    def test_good_production_config(self):
        self.assertEqual(runtime_problems(**self.ok), [])

    def test_default_and_placeholder_secrets_rejected_outside_dev(self):
        self.assertTrue(any("placeholder" in p for p in runtime_problems(**{**self.ok, "jwt_secret": DEFAULT_JWT_SECRET})))
        self.assertTrue(any("placeholder" in p for p in runtime_problems(**{**self.ok, "jwt_secret": "change-me-" + "x" * 40})))
        self.assertEqual(runtime_problems(**{**self.ok, "env": "development", "auth_mode": "demo", "jwt_secret": DEFAULT_JWT_SECRET}), [])

    def test_other_unsafe_combinations(self):
        self.assertTrue(runtime_problems(**{**self.ok, "auth_mode": "demo"}))
        self.assertTrue(runtime_problems(**{**self.ok, "cors_origins": "*"}))
        self.assertTrue(runtime_problems(**{**self.ok, "postgres_password": "123"}))
        self.assertTrue(runtime_problems(**{**self.ok, "livekit_secret": "short"}))
        self.assertEqual(runtime_problems(**{**self.ok, "postgres_password": "123", "database_url_override": True}), [])


if __name__ == "__main__":
    unittest.main()


class CoordinatorJoin(unittest.TestCase):
    def test_coordinator_join_rules(self):
        from app.domain.meeting_room import decide_coordinator_join as d
        self.assertEqual(d(meeting_status="live", participant_status=None).outcome, "allow")
        self.assertEqual(d(meeting_status="live", participant_status="admitted").outcome, "allow")
        self.assertEqual(d(meeting_status="scheduled", participant_status=None).reason, "not_started")
        self.assertEqual(d(meeting_status="ended", participant_status=None).reason, "ended")
        self.assertEqual(d(meeting_status="cancelled", participant_status=None).reason, "cancelled")
        self.assertEqual(d(meeting_status="live", participant_status="removed").outcome, "deny")


class ServerReachability(unittest.TestCase):
    """GET / health probe used by /api/meetings/server-status (no credentials sent)."""

    def test_ws_url_maps_to_http(self):
        from app.integrations.livekit import http_base_from_ws
        self.assertEqual(http_base_from_ws("ws://localhost:7880"), "http://localhost:7880")
        self.assertEqual(http_base_from_ws("wss://meet.cust.edu.pk"), "https://meet.cust.edu.pk")
        self.assertEqual(http_base_from_ws(""), "")
        self.assertEqual(http_base_from_ws("localhost:7880"), "")

    def test_ping_ok_http_error_and_refused(self):
        from app.integrations.livekit import ping
        seen = []

        def ok(req, timeout):
            seen.append((req.full_url, req.get_method(), req.headers))
            return FakeResp("OK")
        self.assertTrue(ping("http://localhost:7880", opener=ok))
        self.assertEqual(seen[0][:2], ("http://localhost:7880/", "GET"))
        self.assertNotIn("Authorization", seen[0][2])

        def http404(req, timeout):
            raise urllib.error.HTTPError(req.full_url, 404, "nf", {}, None)
        self.assertTrue(ping("http://localhost:7880", opener=http404))       # process answers -> reachable

        def refused(req, timeout):
            raise urllib.error.URLError("connection refused")
        self.assertFalse(ping("http://localhost:7880", opener=refused))
        self.assertFalse(ping("", opener=ok))
        self.assertFalse(ping("ftp://x", opener=ok))
