# KRIKBUZZ LIVE — Architecture

## System diagram

```
                         WEB CLIENTS (Next.js PWA, native WS clients, load tests)
                                          │
                              ┌───────────▼───────────┐
                              │  LOAD BALANCER (nginx) │  /api /ws /socket.io → API pool
                              │        :8080           │  everything else    → web
                              └─────┬───────────┬─────┘
                                    │           │
                     ┌──────────────▼─┐     ┌───▼────────────┐      ┌───────────────┐
                     │  API server 1  │     │  API server 2  │      │  web (Next.js)│
                     │ Express + /ws  │     │ Express + /ws  │      └───────────────┘
                     │ + Socket.IO    │     │ + Socket.IO    │
                     │ ConnectionHub  │     │ ConnectionHub  │
                     │ Simulator loop │     │ Simulator loop │  ← only the lease holder bowls
                     └──┬─────────┬───┘     └──┬─────────┬───┘
                        │         │            │         │
                        │   ┌─────▼────────────▼─────┐   │
                        │   │          REDIS         │   │
                        │   │ Pub/Sub event bus      │   │
                        │   │ Socket.IO adapter      │   │
                        │   │ simulator leader lease │   │
                        │   │ chat rate limits       │   │
                        │   │ presence, ask context  │   │
                        │   │ BullMQ queues          │   │
                        │   └─────────┬──────────────┘   │
                        │             │                  │
                   ┌────▼─────────────┼──────────────────▼──┐
                   │              POSTGRESQL                 │
                   │ Ball (source of truth, unique matchId+seq)│
                   │ Innings, Wicket, Partnership, Prediction, │
                   │ PredictionScore, ChatMessage, Commentary… │
                   └────▲─────────────────────────────────────┘
                        │
                 ┌──────┴───────┐
                 │  AI WORKERS  │  BullMQ: per-ball commentary, innings summary
                 │ (worker.ts)  │  Gemini → Groq → deterministic fallback
                 └──────────────┘
```

`docker compose up` runs exactly this: `lb`, `api1`, `api2`, `worker`, `web`, `postgres`, `redis`, plus a one-shot `migrate` job (migrations + seed).

## Source layout

```
apps/server/src
  cricket/      pure scoring engine (no I/O): types, engine (fold of deliveries), generator (seeded RNG), describe
  services/     matchData (state cache, scoreboard/scorecard), simulator, predictions, chat, ask, queue, jobs
  realtime/     bus (Redis Pub/Sub), hub (per-connection ordered delivery + replay), nativeWs (/ws), socketio
  ai/           llm (Gemini/Groq/none + hard timeout), grounding, commentary, moderation, summary
  routes/       auth, matches, admin, feed
  lib/          config-adjacent infra: prisma, redis, lock (lease), auth (JWT/bcrypt), errors, metrics, logger
apps/web/src
  app/          routes: /, /matches/[id], /admin, /login, /signup
  components/   Scoreboard, CommentaryFeed, Scorecard, PredictionPanel, LeaderboardTable, FanChat, AskTheMatch, …
  hooks/        useMatch, useLiveScore, useBallFeed, usePredictions, useLeaderboard, useFanChat, useAskTheMatch
  lib/live.ts   realtime store: per-match lastSeq, dedupe, gap fill, Socket.IO lifecycle
```

## Ball write path (one delivery)

1. The simulator leader (Redis lease `krik:sim:leader`, `SET NX PX` + Lua compare-and-renew, TTL = 4 × tick) ticks every `SIM_INTERVAL_MS` (default 2.5 s, max 3 s).
2. In one PostgreSQL transaction: `SELECT … FROM "Match" … FOR UPDATE` → fold current state → generate the next delivery with a seeded RNG (`rngFor(match.rngSeed, seq)`) → validate it → insert `Ball` with `seq = lastSeq + 1` (unique `(matchId, seq)`) → update `Innings`, `Wicket`, `Partnership`, `Match.lastSeq`.
   The row lock plus the unique constraint make a duplicate ball impossible even if two instances believed they were leader.
3. After commit, the ball and a `score_update` are published on Redis Pub/Sub (`<prefix>:events`). Every API instance's `ConnectionHub` fans them out to its local connections.
4. Prediction windows are opened/scored, and BullMQ jobs are enqueued for AI commentary (and an innings summary at innings end). These never block step 3.

The scoreboard is never stored as mutable state: it is a pure fold of the match's `Ball` rows (`cricket/engine.ts`), cached in memory per `(match edition, lastSeq)`. Any instance can rebuild it from PostgreSQL alone.

## Cricket rules implemented (`cricket/engine.ts`)

- Wides and no-balls are not legal deliveries: they add a 1-run penalty (+ any runs), do not advance the over and count against the bowler.
- Byes and leg-byes are legal deliveries; their runs are extras and not credited to the batter or bowler.
- Strike rotates on odd *completed* runs (bat runs or byes/leg-byes, plus runs completed on a wide/no-ball) and again at the end of every over.
- Dismissals: bowled, caught, lbw, stumped (credited to the bowler) and run out (not credited). The generator only produces wickets on legal deliveries, and the engine validates that the dismissed player is one of the two batters at the crease.
- New bowler every over (never the previous over's bowler), quota `ceil(overs / 5)` overs each.
- An innings ends at 10 wickets, at the configured overs, or (second innings) when the target is reached. The final ball is handled before any over-end strike change.
- Overs are displayed as `completedOvers.ballsInOver` from legal balls only: 119 legal balls = `19.5`.

## Realtime delivery and race-free replay

Two transports share one `ConnectionHub`:

- **Native WebSocket** `GET /ws?matchId=demo&since=100` (the evaluator contract).
- **Socket.IO** `/socket.io` with the Redis adapter, used by the web app (`subscribe {matchId, since}`).

Every connection has a serial task queue and a `lastSent` sequence number.

1. **Register first.** The connection is added to the hub's match room before anything is read, so every live event published from that moment is captured.
2. **Replay is the first queued task.** It reads the high-water mark `hwm = Match.lastSeq` (committed in the same transaction as each ball) and streams persisted balls with `since < seq <= hwm` in ascending order.
3. **Live events are buffered behind the replay** (the queue is the buffer) and cannot overtake it.
4. **Each queued live ball is then checked against `lastSent`:** `seq <= lastSent` → duplicate, dropped. `seq == lastSent + 1` → sent. `seq > lastSent + 1` → the gap is read from PostgreSQL and sent first. No sequence number is ever skipped silently.

The client keeps its own `lastSeq` (`apps/web/src/lib/live.ts`), ignores duplicates, and fills any gap through `GET /api/matches/:id/balls?since=` before applying a newer ball. On reconnect it resubscribes with `since = lastSeq`.

`tests/realtime.test.ts` covers broadcast, ordering, reconnect replay, duplicate suppression, 50 concurrent clients, Socket.IO, and a deliberate replay/live race: balls are bowled while the replay is in flight and the client must receive a contiguous, duplicate-free sequence.

## Predictions

- Windows: while over *n* is in progress, fans may predict over *n + 1*. A prediction for over *k* is rejected (`409 PREDICTION_LOCKED`) once a ball of over *k* exists. The check runs under a row lock on the match, in the same transaction as the insert, so a ball cannot slip in between the check and the insert.
- Uniqueness: `@@unique([userId, matchId, innings, over])` → `409 DUPLICATE_PREDICTION`.
- Scoring when the over completes (or the innings ends mid-over): total runs off the over, including extras, are bucketed (`0-5`, `6-10`, `11+`). 10 points for the right bucket, 3 for an adjacent one, 0 otherwise. `PredictionScore` is unique per prediction and inserted with `ON CONFLICT DO NOTHING`, so retries never score twice. A reconcile pass scores anything missed after a crash.
- Leaderboard ranking: points desc → correct predictions desc → accuracy desc share a `RANK()` (computed in SQL). Within a tied rank, rows are ordered by the earliest first prediction, then user id, so pages are stable. Results are paginated, and the caller's own row comes back as `me`.

## Chat

Order of checks for `POST /api/matches/:id/chat`: JWT auth → Zod validation (1–280 chars after trimming, 10 kB body limit) → Redis sliding-window rate limit (Lua, atomic: 5 messages / 10 s / user → `429` with `Retry-After`) → moderation (local rules, then the LLM when configured, with a hard timeout) → persist → broadcast.
Moderation finishes **before** anything is broadcast. Rejected messages are stored with status `BLOCKED` and return `422 MESSAGE_REJECTED`. They are never broadcast and they show up in the admin moderation log. React escapes all rendered user text, and no HTML is ever rendered from user input.

## AI

### Commentary

- One BullMQ job per ball, with `jobId = commentary:<ballId>`, so a ball is enqueued at most once. Retries use backoff.
- `Commentary` is unique on `ballId`, and the insert is idempotent (`P2002` → another attempt won), so a ball never gets two lines.
- The prompt holds only the ball's own data. The output is checked by `isGrounded`: every number in it must appear in the ball data, or the line is replaced with deterministic template commentary. Calls have a hard timeout (`AI_TIMEOUT_MS`).
- Volume: `AI_COMMENTARY=highlights` (default) sends only wickets, fours and sixes to the LLM. `AI_DAILY_REQUEST_BUDGET` is a Redis counter per UTC day, shared by all instances; commentary may use 60% of it and Ask/moderation/summaries the rest. An HTTP 429 sets a shared Redis cooldown until the provider's retry time, so no instance keeps calling into the limit, and the affected balls get template lines.
- The grounding check reads digits and spelled-out numbers ("ten overs", "half-century"), and doesn't treat "four"/"six" as numbers when they name a boundary.
- Sources: `AI` (LLM accepted), `TEMPLATE` (no provider configured), `FALLBACK` (the LLM failed or was rejected; the error is stored for the admin "AI failures" view).
- The ball and score are broadcast before the job even runs. `commentary_update` follows when the text is ready. If the AI provider is down, the score keeps flowing (covered in `tests/ai.test.ts` with a hanging provider).

### Ask the Match (grounded)

```
question → intent detection (regex rules; LLM classifier only picks from a fixed list)
         → predefined Prisma/state query for that intent (no SQL is ever generated)
         → verified facts + deterministic answer
         → optional LLM rephrase, accepted only if every number in it is in the facts
         → answer {answer, intent, supported, grounded, facts, source}
```

Unsupported questions (career records, forecasts, weather, anything outside the stored match) get an explicit "That information is not available" answer. Follow-up context ("and how many fours?") is kept for a few minutes in Redis, keyed by user or IP.

### Innings summary (bonus)

At each innings end a job builds three highlights, the top batting, best bowling and turning point purely from stored statistics. The LLM may rephrase them under the same number check.

## Security

- bcrypt (cost 12) password hashes, with a constant-time dummy compare for unknown emails; JWT (HS256) with `sub`, `role`; Zod validation on every input.
- Roles `fan` / `admin` are checked server-side (`requireRole('admin')`) on `/api/admin/*` and `POST /api/matches/:id/simulate`. The UI gate is cosmetic.
- Admins are provisioned only through the seed or `npm run create-admin` from `ADMIN_EMAIL` / `ADMIN_PASSWORD`; signup always creates fans. In production the server refuses the example `JWT_SECRET` and `ADMIN_PASSWORD`.
- Helmet headers, CORS allow-list, 10 kB JSON limit, 4 kB WebSocket frame limit, generic auth errors (no user enumeration).
- No secrets in the frontend: only `NEXT_PUBLIC_API_URL` is exposed.

## Scaling to 100,000 concurrent fans

**What was measured:** `loadtest/ws-load.mjs` with 50 native WebSocket clients on one instance on a laptop, 25 s, 10 forced reconnects: p50 16 ms / p95 20 ms broadcast latency, 0 gaps, 0 duplicates. Nothing beyond that has been load-tested, so no claim of 100k capacity is made. The following are the expected bottlenecks and how to address them:

| Bottleneck | Why it appears | Mitigation |
|---|---|---|
| Sockets per instance | Each WS costs memory (~20–50 KB) and file descriptors; JSON serialisation per connection | Serialise each event once per instance instead of once per connection; raise `ulimit -n`; ~10–20k sockets per Node instance → 6–10 instances behind the LB; consider uWebSockets.js |
| Reconnect storms | A deploy or network blip makes every client replay at once, which floods PostgreSQL | Jittered client backoff (Socket.IO default); serve replays from a Redis ring buffer of the last N balls per match before falling back to Postgres; rolling deploys |
| Redis Pub/Sub fan-in | Every instance receives every event (fine for one match, wasteful for many) | Shard channels per match (`events:<matchId>`) and subscribe only to matches with local viewers; Redis Cluster sharded Pub/Sub |
| Socket.IO adapter | Broadcast to rooms spans all nodes | Same per-match sharding; or put native WS + Pub/Sub only on the hot path |
| PostgreSQL connections | Many instances × pool size | PgBouncer (transaction mode); read replicas for leaderboard/ask/history; cache `GET /matches/:id` per `lastSeq` |
| Leaderboard | `RANK()` over all predictions per request | Maintain a Redis sorted set updated at over scoring; paginate from it |
| Chat | 100k fans × 5 msgs / 10 s is far more than anyone can read | Sample/shard rooms, slow mode, server-side batching (deliver chat every 250 ms), moderation queue capacity |
| AI cost/latency | One LLM call per ball is fine; Ask the Match per fan is not | Cache answers per `(intent, lastSeq)`; rate-limit `/ask`; template answers are already free |
| Load balancer | Long-lived connections pin to nodes | L4 balancing for WS, connection draining on deploy, autoscale on socket count, not CPU |

A credible path to 100k is to add Redis-backed replay buffers and per-match channels, then run the existing load test at 1k, 5k and 20k clients per instance (from multiple load generators) and size the fleet from measured numbers.
