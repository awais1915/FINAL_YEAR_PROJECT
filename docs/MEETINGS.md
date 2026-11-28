# Built-in meeting platform

Our own meeting product inside the system (not Teams/Zoom). Browsers talk to a **self-hosted LiveKit SFU** (open source, Apache-2.0)
for audio/video/screen share; this backend decides **who may join**, issues short-lived room tokens, stores chat/participants/minutes
and performs host moderation. Media never flows through FastAPI.

## Status of verification (be honest in your report)
| Part | Status |
|---|---|
| Join policy, host-only lifecycle, token claims (real HS256 decode, expiry, signature), moderation request construction, runtime checks | **Executed here:** 24 unit tests OK |
| DB-backed permission/lifecycle API tests (`tests/test_meetings_api.py`, 15 tests, media server faked) | Written; **not executed** (needs PostgreSQL) |
| Real audio/video, screen share, reconnection, bandwidth behaviour, two-browser test | **NOT tested** (no media server, no browsers in the build sandbox) |
| Meeting room UI: dark full-screen room, lobby with device preview, waiting room, gallery/speaker/screen-share layouts, chat, participants + host controls, reactions, captions (Chrome/Edge), low-bandwidth and audio-only modes, reconnect with back-off, lock/mute/remove/end | **Built** (`frontend/src/pages/MeetingRoom.tsx`, `frontend/src/meeting/*`). Type-checked against stub typings only: **never compiled with the real `livekit-client` package or run in a browser** |
| Recording, server-side captions, virtual backgrounds, host transfer | Not implemented (see "Limits") |

## Architecture
```
Browser (React + livekit-client)  --wss-->  LiveKit SFU  (media, screen share, data channel)
        |  REST (JWT)                              ^  server API (admin token)
        v                                          |
FastAPI /api/meetings/*  --------------------------+   RemoveParticipant / MutePublishedTrack / DeleteRoom
  join policy -> room token (JWT signed with LIVEKIT_API_SECRET, TTL <= 6 h)
  chat, participants, waiting room, minutes, attendance (PostgreSQL)
```
* One identity per user (`u<id>`): a second tab replaces the first instead of creating a duplicate participant.
* Waiting room is enforced server-side: no token is issued until the host admits the student.
* A student without a participant row gets **404** for any meeting id, so guessing ids reveals nothing.
* The Coordinator has **no** meeting access (HTTP 403 on every meeting route). Only a supervisor hosts, only with assigned students.
* Leaving never ends the room; only the host can End for everyone. Ending keeps chat, attendance, minutes and action items.

## API (all under /api, JWT required)
`GET /meetings/server-status` · `POST /meetings` · `GET /meetings?when=` · `GET|PATCH /meetings/{id}` · `POST /meetings/{id}/start|join|leave|end|cancel|settings|hand|notes`
· `GET /meetings/{id}/participants` · `POST /meetings/{id}/participants/{user}/admit|deny|remove|mute` · `GET|POST /meetings/{id}/messages` · `GET /meetings/{id}/ics`

## Run the media server (development)
```
cd infra
set LIVEKIT_API_KEY=devkey                 (PowerShell: $env:LIVEKIT_API_KEY="devkey")
set LIVEKIT_API_SECRET=<48+ random chars>   (same values in backend/.env)
docker compose -f docker-compose.meetings.yml up
```
`localhost` is treated as a secure context by browsers, so camera/microphone work over plain http locally.

## Production requirements
1. **HTTPS/WSS is mandatory**: browsers block camera, microphone and screen capture on non-secure origins. Put LiveKit's 7880 behind a reverse proxy (Caddy/nginx) with a TLS certificate and set `LIVEKIT_URL=wss://meet.<domain>`.
2. **TURN relay** for strict university networks: enable `turn:` in `livekit.yaml` (needs DNS name + certificate; open UDP 3478, TCP 5349, TCP 7881 and the UDP media range). Without TURN some users cannot connect.
3. Public IP on the VM and `use_external_ip: true`. Size: a 2-4 vCPU VM serves a supervisor section (up to 50 people, typically 5-20 on camera).
4. Backend env: `LIVEKIT_URL`, `LIVEKIT_HTTP_URL` (internal URL), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (>= 32 chars; startup refuses weaker values outside development).
5. Open-source SFU alternatives (mediasoup) were considered; LiveKit was chosen for its maintained client SDK, simulcast/adaptive streaming, data channels, built-in TURN and a documented server API, which keeps our code to policy and UI.

## Poor-network behaviour (implemented in the UI; NOT yet tested on a throttled network)
Simulcast + adaptive stream + dynacast, DTX audio, manual Low bandwidth mode (320x180 @15 fps and LOW remote quality), Turn off incoming video, one-click Audio only, a weak-connection banner after 8 s of poor quality, bounded automatic rejoin (1 s, 2 s, 4 s then a manual Rejoin button). Test with Chrome DevTools > Network throttling (Slow 3G) and 'Offline' before claiming any of it works. Per-track packet-loss/RTT numbers are not shown; only the SDK's connection-quality level is.

## Limits (do not claim these)
* **Recording**: not implemented (would need LiveKit Egress, storage and a consent policy).
* **Captions**: only possible in the browser via the Web Speech API (Chrome/Edge); not server-side and not available everywhere.
* **Virtual backgrounds / noise suppression**: client-side, depend on browser and CPU; echo cancellation uses the browser's built-in processing.
* **Host transfer**: not supported (the host is the organising supervisor by design).
* **Screen sharing**: desktop browsers only; mobile browsers generally cannot share their screen.
* **Picture-in-picture**: browser dependent.

## Two-browser acceptance test (do this on your machine)
Browser A: supervisor, browser B (private window): student. Supervisor creates a meeting for the student and starts it; the student joins and is admitted from the waiting room; check audio both ways, mute, camera off/on, screen share, chat, hand raise, lock, remove, leave and rejoin, End for everyone, then open history. Also confirm a third, unassigned student cannot open the meeting.
