# Krikbuzz Live AI

Real-time, AI-powered cricket match centre featuring live scores, ball-by-ball WebSocket streaming with gap-free reconnect replay, over predictions, live leaderboard, AI-moderated fan chat, and grounded *"Ask the Match"* Q&A.

Built with **React 19 + Vite + TypeScript**, **Node.js + Express 5 + TypeScript**, **MongoDB + Mongoose**, native **`ws` WebSockets**, **JWT + bcrypt**, **Zod**, and optional **Gemini / Groq / OpenRouter** LLM integration.

---

## Feature Status

| Feature | Status | Notes |
|---|---|---|
| M1 Auth & roles (`fan` / `admin`) | Done | Server-enforced roles, bcrypt hashing, Bearer JWT |
| M2 Live feed & accurate scorecard | Done | Sequenced deliveries, legal-ball overs, CRR, extras, batting/bowling tables |
| M3 Realtime WebSocket + replay | Done | `/ws?matchId=<id>&since=<seq>`, buffer-first replay → live handoff, 30s heartbeat |
| M4 Predictions & leaderboard | Done | Over-start lock, unique index (1 per fan per over), `10` exact / `3` adjacent scoring |
| M5 Fan chat + rate limit + moderation | Done | Realtime broadcast, 5 msgs / 10s (`429`), abuse blocked (`422`) |
| M6 AI commentary & Ask the Match | Done | Non-blocking 1-line commentary, strictly grounded Q&A with deterministic fallback |
| M7 Mobile-first accessible UI | Done | Responsive tabs (mobile) + 2-column grid (desktop), loading/empty/error states |
| G2 AI innings summary (3 highlights) | Done | Generated and broadcast at innings end |
| Always-live `demo` simulator | Done | Runs every `2.5s` (≤ `3s`), loops forever with strictly monotonic `seq` |
| Bonus: Voice *"Ask the Match"* | Done | Web Speech API mic input + auto-submit + read-aloud (`speechSynthesis`) |
| Bonus: Wicket Notifications | Done | Opt-in browser Notification API alerts on live wickets |
| Bonus: PWA Manifest & Offline Cache | Done | Installable `manifest.json` + cached offline scorecard snapshot |
| G1 Redis pub/sub multi-instance WS | Pending | Optional scaling enhancement |

---

## Required API & WebSocket Contract

| Method / Path | Auth | Request / Query | Response |
|---|---|---|---|
| `GET /api/health` | Public | — | `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ name, email, password }` | `201 { token, user }` (role forced to `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` | `200 { token, user }` |
| `GET /api/auth/me` | Bearer | — | `200 { user }` |
| `GET /api/matches` | Public | — | `200 { matches }` |
| `GET /api/matches/:id` | Public | — | `200 { match }` (includes computed `stats`) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `since`, `limit` | `200 { balls }` (strictly after `seq`, ordered) |
| `WS /ws?matchId=<id>&since=<seq>` | Public | `matchId`, `since` | JSON events (`ball`, `commentary`, `score_update`, `chat`, `leaderboard`, `innings_summary`, `connected`) |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` | `201 { prediction }` (`0-5 \| 6-10 \| 11+`, locked once over starts) |
| `GET /api/matches/:id/predictions` | Bearer | — | `200 { predictions }` |
| `GET /api/matches/:id/leaderboard` | Public | — | `200 { leaderboard }` |
| `GET /api/matches/:id/chat` | Public | `limit` | `200 { messages }` |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` | `201 { message }` (`429` rate limit, `422` moderation) |
| `POST /api/matches/:id/ask` | Optional | `{ question }` | `200 { answer, grounded, source }` |
| `POST /api/matches/:id/simulate` | Admin | — | `201 { ball }` (`403` for non-admin) |

---

## Local Setup

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env
# Fill in MONGODB_URI, JWT_SECRET, optional ADMIN_EMAIL/ADMIN_PASSWORD and LLM_API_KEY
npm run dev
```

### 2. Frontend
```bash
cd client
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`. The backend runs on `http://localhost:5000`.

### Environment Files
- See [backend/.env.example](backend/.env.example) for all backend environment variables.
- See [client/.env.example](client/.env.example) for `VITE_API_URL` and `VITE_WS_URL`.

---

## Test Logins
Configure your seeded admin account in `backend/.env`:
```env
ADMIN_EMAIL=admin@krikbuzz.local
ADMIN_PASSWORD=<set-a-strong-password>
```
Any user registered via `POST /api/auth/signup` (or the **Sign Up** tab in the UI) receives the `fan` role automatically.

---

## Verification Commands

```bash
# Backend
cd backend
npm run typecheck
npm run build
npm test

# Live contract + 50 concurrent WebSocket client fan-out test (server must be running)
npm run verify:live

# Frontend
cd client
npx tsc --noEmit -p tsconfig.app.json
npm run lint
npm run build
```

---

## Docker (Optional)

```bash
docker compose up --build
```
Ensure `backend/.env` is configured before starting Compose.

---

## AI Usage Log
- **Assistance used for:** Architecture review, boilerplate generation for TypeScript Express/Mongoose modules, WebSocket replay buffering pattern, React UI components, unit test scaffolding, and documentation drafts.
- **Manually verified / owned:** Requirement reconciliation against the brief contract, environment configuration, MongoDB Atlas setup, Git commit history, and end-to-end testing.
