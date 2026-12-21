# KRIKBUZZ LIVE — API reference

Base URL: `http://localhost:4000` in local dev. Behind the Docker load balancer it is `http://localhost:8080`, with the same paths.
All bodies are JSON. Authenticated routes need `Authorization: Bearer <JWT>`.

Errors always look like `{"error": "<human message>", "code": "<MACHINE_CODE>", "details"?: {...}}`:

| HTTP | code | when |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_OVER` | body/query failed validation |
| 401 | `UNAUTHORIZED` | missing/invalid token, bad credentials |
| 403 | `FORBIDDEN` | authenticated but not an admin |
| 404 | `NOT_FOUND` | unknown match / route |
| 409 | `CONFLICT` (email taken), `DUPLICATE_PREDICTION`, `PREDICTION_LOCKED` | |
| 413 | | body over 10 kB |
| 422 | `MESSAGE_REJECTED` | chat message blocked by moderation |
| 429 | `RATE_LIMITED` | more than 5 chat messages / 10 s (`Retry-After` header set) |

## Health

`GET /api/health` → `200 {"status":"ok"}`

## Auth

`POST /api/auth/signup`
```json
{ "email": "fan@example.com", "password": "SecurePassword123", "name": "Cricket Fan" }
```
→ `201`
```json
{ "token": "JWT_TOKEN", "user": { "id": "…", "name": "Cricket Fan", "email": "fan@example.com", "role": "fan" } }
```
Password 8–128 chars, name 2–40 chars. Signup always creates a `fan`. A duplicate email returns `409`.

`POST /api/auth/login` `{ "email", "password" }` → `200` with the same shape. Wrong email and wrong password both give the same `401`.

`GET /api/auth/me` (auth) → `{ "user": {…} }`

## Matches

`GET /api/matches` → `{ "matches": [ { id, title, venue, format, status: "UPCOMING"|"LIVE"|"COMPLETED", simStatus, isDemo, edition, oversPerInnings, startTime, result, lastSeq, homeTeam, awayTeam, innings: [...] } ] }`

`GET /api/matches/:id` → `{ match, teams, scoreboard, scorecard, summaries, online }`
- `scoreboard`: runs, wickets, overs (`"19.5"`), legalBalls, runRate, requiredRunRate, target, runsNeeded, ballsRemaining, striker, nonStriker, bowler, partnership, lastSix, thisOver, statusText, result
- `scorecard[]`: per innings: batting, didNotBat, bowling, fallOfWickets, partnerships, extras, overHistory

`GET /api/matches/:id/balls?since=:seq&limit=1000` → `{ "balls": [ BallEvent… ], "lastSeq": 826, "hasMore": false }`
Balls with `seq > since`, ascending. `since` defaults to 0.

`GET /api/matches/:id/stats` → Manhattan/worm data and per-innings counts (dots, 1s, 2s, 4s, 6s, extras)

### BallEvent

```json
{
  "type": "ball", "seq": 101, "matchId": "demo", "innings": 1,
  "over": 19, "ball": 3, "label": "19.3",
  "runs": 4, "batRuns": 4, "extras": 0, "extraType": "NONE",
  "wicket": false, "dismissalType": null, "legalDelivery": true,
  "isBoundary": true, "isSix": false,
  "strikerId": "…", "nonStrikerId": "…", "bowlerId": "…",
  "score": { "runs": 160, "wickets": 4, "overs": "19.3" },
  "description": "FOUR! …", "commentary": "…", "commentarySource": "AI|TEMPLATE|FALLBACK|null",
  "timestamp": "2026-12-21T10:00:00.000Z"
}
```
`over` is 0-based (`over: 19` is the 20th over, shown as `19.x`). `ball` counts legal balls in the over. A wide or no-ball keeps the number of the legal ball before it.
`extraType`: `NONE | WIDE | NO_BALL | BYE | LEG_BYE`. `runs` is the total off the delivery, including extras.

## Predictions

`POST /api/matches/:id/predictions` (auth)
```json
{ "innings": 1, "over": 19, "bucket": "6-10" }
```
`bucket` ∈ `"0-5" | "6-10" | "11+"`. `over` is 0-based, as in BallEvent: `over: 19` is the 20th over, which the UI shows as "Over 20".
→ `201 { "prediction": {…} }`
- `409 PREDICTION_LOCKED`: the over has started (any delivery of it exists), or the match is completed
- `409 DUPLICATE_PREDICTION`: already predicted this innings and over

`GET /api/matches/:id/predictions` (optional auth) → open window, bucket distribution, community accuracy, and (when authenticated) your predictions and points.

Scoring: 10 points for the exact bucket, 3 for an adjacent one, 0 otherwise. It runs once, when the over completes.

## Leaderboard

`GET /api/matches/:id/leaderboard?page=1&pageSize=20` (optional auth)
```json
{ "leaderboard": [ { "rank": 1, "userId": "…", "name": "…", "points": 23, "correct": 2, "total": 4, "scored": 4, "accuracy": 50 } ],
  "entries": [ "…same as leaderboard…" ], "page": 1, "pageSize": 20, "total": 37, "totalPages": 2, "me": { "rank": 5, "…": "…" } }
```
Order: points → correct → accuracy (shared `RANK()`), then earliest first prediction, then user id.

## Chat

`POST /api/matches/:id/chat` (auth) `{ "text": "What a brilliant six!" }` (1–280 chars)
→ `201 { "message": { id, matchId, text, createdAt, user: { id, name, role } } }`
- `422 MESSAGE_REJECTED` with the moderation reason. The message is stored as BLOCKED and never broadcast.
- `429 RATE_LIMITED` with a `Retry-After` header.

`GET /api/matches/:id/chat?limit=50&before=<ISO date>` → `{ "messages": [...] }` (approved messages only)

## Ask the Match

`POST /api/matches/:id/ask` (optional auth) `{ "question": "Who is the top scorer?" }`
```json
{ "answer": "Kabir Shetty is the top scorer with 57 runs off 29 balls.",
  "intent": "top_scorer", "supported": true, "grounded": true, "source": "template|llm",
  "facts": { "…": "values read from PostgreSQL" }, "suggestions": ["…"] }
```
Supported intents: `top_scorer, best_bowler, most_boundaries, highest_partnership, current_partnership, required_rate, run_rate, current_bowler, current_batters, wickets_fallen, last_wicket, sixes, fours, boundaries, overs_remaining, last_over, target, extras, result, score, player`.
Anything else returns `supported: false` and an answer saying the information is not available.

`GET /api/matches/:id/ask/suggestions` → `{ "suggestions": [...] }`

## Simulator control (admin)

`POST /api/matches/:id/simulate` (admin) `{ "action": "start|stop|pause|resume|step|restart" }` (default `step`)
→ `{ "matchId", "action", "status", "simStatus", "lastSeq", "result" }`. Fans get `403`, anonymous callers `401`. Every action is written to `AdminAuditLog`.

## Admin (all admin-only)

| Route | Returns |
|---|---|
| `GET /api/admin/overview` | health (API, PostgreSQL, Redis, leader), connected fans per instance, users, chat blocked, commentary fallbacks, matches |
| `GET /api/admin/metrics` | this instance's HTTP/WS/simulator/AI metrics (latency p50/p95, messages sent, replays, gap fills, duplicates dropped) |
| `GET /api/admin/balls?matchId=demo&page=` | ball history with commentary source |
| `GET /api/admin/predictions?matchId=demo&page=` | predictions with scores |
| `GET /api/admin/moderation?page=` | blocked chat messages and reasons |
| `GET /api/admin/commentary-failures?page=` | balls whose LLM commentary failed, with the error |
| `GET /api/admin/audit?page=` | admin audit log |

`GET /api/feed` → latest results and trending chat for the home page.

## WebSocket: native

```
ws://localhost:4000/ws?matchId=demo&since=100
```
- `matchId` (default `demo`). An unknown match closes with code `4404`.
- `since` (optional): replay every persisted ball with `seq > since` first, in ascending order, then continue live. Without `since`, only live balls are sent.
- `token` (optional JWT). An invalid token closes with code `4401`.
- `events=all` (optional): also receive `score_update`, `commentary_update`, `prediction_update`, `leaderboard_update`, `chat_message`, `wicket_alert`, `innings_end`, `match_status`, `replay_complete`. It also enables `{"type":"ping"}` → `{"type":"pong"}`.

By default every frame is a ball: `{"type":"ball","seq":101,…}` (BallEvent above). Delivery per connection is ordered, gap-free (gaps are filled from PostgreSQL) and duplicate-free. Clients should still dedupe by `seq` across reconnects.

## WebSocket: Socket.IO (used by the web app)

Path `/socket.io`, optional `auth: { token }`. Emit `subscribe { matchId, since }` (subscribing to another match replaces the previous subscription).
Events: `ball`, `score_update`, `commentary_update`, `prediction_update`, `leaderboard_update`, `chat_message`, `wicket_alert`, `innings_end`, `innings_summary`, `match_status` (`LIVE | COMPLETED | RESET`), `presence`, `replay_complete`. The replay and ordering guarantees are the same as for native WS.
