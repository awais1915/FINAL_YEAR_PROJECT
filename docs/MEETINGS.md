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
* The Coordinator sees **every** meeting of every section (supervisor, section, status, time, invited / in-room counts) on
  Coordinator > Meetings and may **optionally** join any *live* meeting (`role=observer`, not subject to the waiting room or lock,
  announced in the chat). The Coordinator is never invited automatically, cannot create/start/end/moderate/change meetings or
  action items, and the host can still remove the Coordinator from their meeting. Only a supervisor hosts, only with assigned students.
* Leaving never ends the room; only the host can End for everyone. Ending keeps chat, attendance, minutes and action items.

## API (all under /api, JWT required)
`GET /meetings/server-status` · `POST /meetings` · `GET /meetings?when=all|upcoming|past|live[&section_id=]` · `GET|PATCH /meetings/{id}` · `POST /meetings/{id}/start|join|leave|end|cancel|settings|hand|notes`
· `GET /meetings/{id}/participants` · `POST /meetings/{id}/participants/{user}/admit|deny|remove|mute` · `GET|POST /meetings/{id}/messages` · `GET /meetings/{id}/ics`

## Run the media server (development)
**Easiest (Windows):** from the project folder run `infra\start-meeting-server.cmd`.
It reads `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` from `backend\.env` (never prints the secret), starts the server and waits until it
answers on port 7880. It uses, in this order:
1. `infra\livekit\bin\livekit-server.exe` - no Docker needed. Download `livekit_<version>_windows_amd64.zip` once from
   https://github.com/livekit/livekit/releases/latest and put `livekit-server.exe` in `infra\livekit\bin\` (git-ignored).
2. Docker Desktop with `infra/docker-compose.meetings.yml`.

Options: `-NodeIp 192.168.1.20` (this computer's LAN IP) so other laptops on the same Wi-Fi can join; `-Stop` to stop it.

`backend\.env` must contain `LIVEKIT_URL=ws://localhost:7880`, `LIVEKIT_HTTP_URL=http://localhost:7880` and the key/secret
(secret >= 32 characters). Restart the backend after changing `.env`.

Manual Docker start (same thing):
```
cd infra
set LIVEKIT_API_KEY=<key from backend/.env>          (PowerShell: $env:LIVEKIT_API_KEY="...")
set LIVEKIT_API_SECRET=<secret from backend/.env>
docker compose -f docker-compose.meetings.yml up -d
```
**Why `--node-ip 127.0.0.1`:** the server tells browsers which IP to send audio/video to. Inside Docker Desktop that would be the
container's internal 172.x address, which Windows/macOS cannot reach, so the page connects but media fails. The compose file now
advertises `127.0.0.1` by default (override with `LIVEKIT_NODE_IP`).

**Lobby check:** `GET /api/meetings/server-status` now also tells whether the server actually answers (`reachable`, checked from
the backend with a plain `GET /`, cached 10 s, no credentials sent). When it is down the lobby shows "The meeting server is not
running…" with a **Check again** button (it also re-checks every 15 s), instead of failing only after the user clicks Join.

`localhost` is treated as a secure context by browsers, so camera/microphone work over plain http locally. Other computers must use
https (see below) or the browser will block their camera/microphone.

## Device selection (lobby and in-room "More" menu)
Chrome/Edge on Windows list two extra pseudo-devices, "Default - …" and "Communications - …", which duplicate a real device. The
lists now show one **System default (device name)** entry followed by each real device once (USB ids removed). The dropdowns use
a dark colour scheme so the options are readable, the in-room list shows the device currently in use, lists refresh when a headset
or webcam is plugged in or removed, an unplugged choice falls back to the system default, and the Speaker list appears only in
browsers that support choosing the output device (Chrome/Edge).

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
