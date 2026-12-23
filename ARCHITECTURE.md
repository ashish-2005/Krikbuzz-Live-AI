# Architecture — Krikbuzz Live AI

## System Diagram

```mermaid
flowchart LR
  subgraph Client["React + Vite + TypeScript (Mobile-First)"]
    UI["Scoreboard / Feed / Scorecard / Predict / Chat / Ask AI"]
    WSClient["useMatchSocket Hook\n(auto-reconnect + lastSeq)"]
  end

  subgraph Backend["Node.js + Express 5 + TypeScript"]
    API["REST API\n/api/auth, /api/matches/*"]
    Sim["Match Simulator\n(demo loop <= 3s, per-match lock)"]
    Hub["Native ws Hub\n(/ws?matchId=<id>&since=<seq>)"]
    Pred["Prediction Engine\n(lock + bulk scoring)"]
    Chat["Chat Service\n(5/10s limiter + moderation)"]
    AI["AI Service\n(non-blocking commentary,\ngrounded Q&A, G2 summary)"]
  end

  DB[("MongoDB\nusers, matches, balls,\npredictions, chatmessages")]
  LLM["LLM Provider\n(Gemini / Groq / OpenRouter)"]

  UI -->|HTTPS + Bearer JWT| API
  WSClient <-->|WebSocket| Hub
  API --> Pred
  API --> Chat
  API --> AI
  Sim -->|Persist seq+1| DB
  Sim -->|Immediate fan-out| Hub
  Sim -.->|Async non-blocking| AI
  Sim -.->|Over end| Pred
  Hub -->|Replay missed balls| DB
  Pred --> DB
  Chat --> DB
  AI -->|Deterministic stats| DB
  AI -.->|Grounded prompt| LLM
```

---

## Data Model & Key Indexes

1. **`users`**
   - `name`, `email` (unique, lowercase), `passwordHash` (`select: false`), `role` (`"fan" | "admin"`).
2. **`matches`**
   - `matchId` (unique, e.g. `"demo"`), `cycle`, `currentInnings`, `lastSeq` (strictly monotonic), `score` snapshot, `inningsSummaries[]` (G2).
   - **Looping strategy:** When a `demo` match finishes, `cycle` increments and the scoreboard resets for the next match loop while **`lastSeq` keeps climbing monotonically**. Reconnecting clients using `?since=<seq>` never see sequence collisions.
3. **`balls`**
   - Unique compound index: `{ matchId: 1, seq: 1 }` — guarantees strictly ordered, duplicate-free deliveries.
   - Secondary index: `{ matchId: 1, cycle: 1, innings: 1, over: 1 }` — fast over-level prediction scoring and stats aggregation.
   - Stores `isLegal`, `extrasType`, `runsBat`, `runsExtra`, `runsTotal`, `isWicket`, `commentary` (instant fallback), and `aiCommentary` (async LLM patch).
4. **`predictions`**
   - Unique compound index: `{ matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 }` — enforces one prediction per fan per over atomically at the database level (race-condition proof).
   - Secondary index: `{ matchId: 1, cycle: 1, status: 1, innings: 1, over: 1 }` — fast over-end batch scoring.
5. **`chatmessages`**
   - Index: `{ matchId: 1, createdAt: -1 }` — fast recent chat retrieval.

---

## Core Design Walkthroughs

### 1. How a Reconnecting Fan Gets Missed Balls (Zero Gaps, Zero Duplicates)
Handled in [backend/src/websocket/wsHub.ts](backend/src/websocket/wsHub.ts):
1. Client connects to `/ws?matchId=demo&since=<lastSeq>`.
2. Server immediately registers the socket in `pending[matchId]` **before** awaiting any database query.
3. Any live ball broadcast during the replay query is appended to that socket's `buffer`.
4. Server queries MongoDB for `Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 })` in batches of 500 and sends them in order while updating `client.lastSentSeq`.
5. Once replay finishes, the server flushes `client.buffer`, dropping any event with `seq <= client.lastSentSeq`, then promotes the socket to `rooms[matchId]` in a single synchronous turn of the JS event loop.
6. Client (`useMatchSocket.ts`) also tracks `lastSeqRef`, listens to browser `online`/`offline` events, and uses exponential-backoff reconnection.

### 2. How We Stop the AI From Inventing Stats
Handled in [backend/src/services/ai.service.ts](backend/src/services/ai.service.ts) and [backend/src/services/match.service.ts](backend/src/services/match.service.ts):
1. Every stat is computed **deterministically** from persisted `Ball` records (`computeMatchStats`) — never guessed by an LLM.
2. Common factual queries (`top scorer`, `top wicket taker`, `score`, `extras`, `fall of wickets`, `recent balls`, specific players) and clearly external/unanswerable queries (`weather`, `future winner`, `player age`, `tickets`) are resolved deterministically without hallucination risk.
3. For open-ended match questions sent to the LLM, we pass **only** the verified JSON stats with `temperature: 0` and an explicit refusal instruction when data is insufficient.
4. For ball commentary, the LLM call runs **asynchronously after** the ball is saved and broadcast, patching `aiCommentary` later so the live feed is never blocked or slowed down.

### 3. What Breaks First at 100,000 Fans (and How to Scale)
1. **Single-node WebSocket fan-out & memory:** One Node process holding 100k sockets hits CPU/GC/FD pressure. **Fix:** Run multiple stateless WS gateway nodes behind a load balancer with **Redis Pub/Sub** (G1) or Kafka/NATS distributing serialized ball events.
2. **MongoDB reads during mass reconnects:** A brief network blip causing 50k clients to reconnect simultaneously with `?since=<seq>` will spike DB reads. **Fix:** Cache the last ~200 balls per match in **Redis Sorted Sets** (`ZRANGEBYSCORE`), serving reconnect replays from memory and falling back to MongoDB only for older gaps.
3. **In-memory chat rate limiter:** Per-process `Map` doesn't coordinate across multiple instances. **Fix:** Move sliding-window rate limiting to **Redis** (`INCR`/`EXPIRE` or Lua script).
4. **LLM rate limits & latency:** Running AI commentary or moderation on every message at scale will hit provider quotas. **Fix:** Decouple via a queue with graceful fallback, cache identical Q&A queries per `lastSeq`, and run fast local pre-filtering before LLM moderation.

---

## Key Trade-Offs
- **Native `ws` over Socket.IO:** Lighter wire protocol, exact control over `?matchId=<id>&since=<seq>` query handling, pre-serialized single `JSON.stringify` broadcast per ball.
- **Deterministic stats + MongoDB as source of truth:** Slightly more read compute on scorecard refresh, but guarantees exact overs/run-rate math and eliminates AI hallucinations.
- **Monotonic `seq` across `demo` cycles:** Slightly larger `seq` integers over time, in exchange for rock-solid replay semantics that never reset or confuse reconnecting clients.
- **Per-match Promise lock in simulator:** Serializes concurrent manual `POST /simulate` calls and background ticks in a single instance; in a multi-instance deployment this would move to a Redis distributed lock or dedicated single-writer simulator worker.
