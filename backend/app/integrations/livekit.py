"""LiveKit integration (self-hosted SFU). Media NEVER passes through this application.

* Access tokens are short-lived JWTs signed with the LiveKit API secret, which exists only on the server.
* Moderation (mute / remove / end room) calls LiveKit's server API with a separate admin token.
The HTTP opener is injectable so request construction is unit-tested without a LiveKit server.
Not verified against a live LiveKit server in the build sandbox (no network, no server): see docs/MEETINGS.md.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse

import jwt


class LiveKitError(Exception):
    """Safe, user-facing description of a failed media-server call."""


class LiveKitNotConfigured(LiveKitError):
    pass


def participant_token(*, api_key: str, api_secret: str, identity: str, name: str, room: str, permissions: dict,
                      ttl_seconds: int = 3600, metadata: str | None = None, now: float | None = None) -> str:
    if not (api_key and api_secret):
        raise LiveKitNotConfigured("The meeting server is not configured.")
    if not identity or not room:
        raise ValueError("identity and room are required")
    t = int(now if now is not None else time.time())
    video = {"roomJoin": True, "room": room, "canPublish": bool(permissions.get("can_publish", True)),
             "canSubscribe": bool(permissions.get("can_subscribe", True)), "canPublishData": bool(permissions.get("can_publish_data", True)),
             "canUpdateOwnMetadata": bool(permissions.get("can_update_own_metadata", True)), "roomAdmin": False}
    if permissions.get("can_publish_sources"):
        video["canPublishSources"] = list(permissions["can_publish_sources"])
    claims = {"iss": api_key, "sub": identity, "name": name[:100], "nbf": t - 10, "exp": t + max(60, min(ttl_seconds, 6 * 3600)), "video": video}
    if metadata:
        claims["metadata"] = metadata[:1000]
    return jwt.encode(claims, api_secret, algorithm="HS256")


def admin_token(*, api_key: str, api_secret: str, room: str, ttl_seconds: int = 60, now: float | None = None) -> str:
    """Server-to-server token for moderation calls. Never sent to a browser."""
    if not (api_key and api_secret):
        raise LiveKitNotConfigured("The meeting server is not configured.")
    t = int(now if now is not None else time.time())
    return jwt.encode({"iss": api_key, "sub": "server", "nbf": t - 10, "exp": t + ttl_seconds,
                       "video": {"roomCreate": True, "roomList": True, "roomAdmin": True, "room": room}}, api_secret, algorithm="HS256")


def http_base_from_ws(ws_url: str) -> str:
    """ws://host:7880 -> http://host:7880, wss://h -> https://h. Empty string when the URL is not usable."""
    p = urlparse(ws_url or "")
    scheme = {"ws": "http", "wss": "https", "http": "http", "https": "https"}.get(p.scheme)
    return f"{scheme}://{p.netloc}" if scheme and p.hostname else ""


def ping(http_url: str, opener=urllib.request.urlopen, timeout: float = 2.0) -> bool:
    """True when something answers HTTP at the media server URL. LiveKit answers GET / with 200 "OK".
    Any HTTP status counts as reachable (the process is up); refused connections, DNS errors and time-outs do not.
    No credentials are sent."""
    p = urlparse(http_url or "")
    if p.scheme not in {"http", "https"} or not p.hostname:
        return False
    try:
        with opener(urllib.request.Request(http_url.rstrip("/") + "/", method="GET"), timeout=timeout) as r:
            r.read()
        return True
    except urllib.error.HTTPError:
        return True
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return False


class RoomService:
    def __init__(self, http_url: str, api_key: str, api_secret: str, opener=urllib.request.urlopen, timeout: float = 5.0):
        p = urlparse(http_url or "")
        if p.scheme not in {"http", "https"} or not p.hostname:
            raise LiveKitNotConfigured("The meeting server URL is not configured.")
        self.base, self.key, self.secret, self.opener, self.timeout = http_url.rstrip("/"), api_key, api_secret, opener, timeout

    def _call(self, method: str, room: str, payload: dict) -> dict:
        tok = admin_token(api_key=self.key, api_secret=self.secret, room=room)
        req = urllib.request.Request(f"{self.base}/twirp/livekit.RoomService/{method}", data=json.dumps(payload).encode(), method="POST",
                                     headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
        try:
            with self.opener(req, timeout=self.timeout) as r:
                body = r.read()
                return json.loads(body.decode() or "{}")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return {}          # room/participant already gone: treat as done
            raise LiveKitError(f"Meeting server rejected the request ({e.code}).")
        except (urllib.error.URLError, TimeoutError, OSError):
            raise LiveKitError("Could not reach the meeting server.")
        except ValueError:
            raise LiveKitError("The meeting server returned an invalid response.")

    def remove_participant(self, room: str, identity: str) -> None:
        self._call("RemoveParticipant", room, {"room": room, "identity": identity})

    def delete_room(self, room: str) -> None:
        self._call("DeleteRoom", room, {"room": room})

    def mute_participant(self, room: str, identity: str) -> int:
        """Mute every published audio track of the participant. Returns how many tracks were muted."""
        info = self._call("ListParticipants", room, {"room": room})
        muted = 0
        for p in info.get("participants", []):
            if p.get("identity") != identity:
                continue
            for t in p.get("tracks", []):
                if str(t.get("type", "")).upper() in {"AUDIO", "0"} and not t.get("muted") and t.get("sid"):
                    self._call("MutePublishedTrack", room, {"room": room, "identity": identity, "track_sid": t["sid"], "muted": True})
                    muted += 1
        return muted
