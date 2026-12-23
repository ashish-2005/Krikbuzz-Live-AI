import assert from "node:assert/strict";
import { WebSocket } from "ws";

const BASE_URL = (process.env.BASE_URL ?? "http://localhost:5000").replace(/\/+$/, "");
const WS_URL = (process.env.WS_URL ?? BASE_URL.replace(/^http/, "ws")).replace(/\/+$/, "");
const CLIENT_COUNT = Number(process.env.WS_CLIENTS ?? 50);

const jsonFetch = async (path: string, init?: RequestInit) => {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, body };
};

const run = async (): Promise<void> => {
  console.log(`Verifying Krikbuzz Live AI at ${BASE_URL} (${CLIENT_COUNT} WS clients)`);

  // 1. Health contract
  const health = await jsonFetch("/api/health");
  assert.equal(health.status, 200, "Health should return 200");
  assert.equal(health.body.status, "ok", 'Health must return { "status": "ok" }');
  console.log("PASS: GET /api/health");

  // 2. Auth signup + login + role enforcement
  const testEmail = `verify-${Date.now()}@krikbuzz.local`;
  const testPassword = "VerifyPassword123!";
  const signup = await jsonFetch("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({ name: "Verify Fan", email: testEmail, password: testPassword }),
  });
  assert.equal(
    signup.status,
    201,
    `Signup should return 201, got ${signup.status}: ${JSON.stringify(signup.body)}`
  );
  assert.equal(typeof signup.body.token, "string", "Signup must return token");
  const signupUser = signup.body.user as { role?: string };
  assert.equal(signupUser?.role, "fan", "Signup role must be forced to fan");

  const login = await jsonFetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: testEmail, password: testPassword }),
  });
  assert.equal(login.status, 200, "Login should return 200");
  const token = login.body.token as string;
  console.log("PASS: POST /api/auth/signup & /api/auth/login");

  // 3. Admin-only simulate rejected for fan
  const simFan = await jsonFetch("/api/matches/demo/simulate", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(simFan.status, 403, "Fan must receive 403 on simulate");
  console.log("PASS: POST /api/matches/demo/simulate role guard (403)");

  // 4. Matches & balls contract
  const matches = await jsonFetch("/api/matches");
  assert.equal(matches.status, 200);
  const matchList = matches.body.matches as Array<{ matchId: string; lastSeq: number }>;
  const demo = matchList.find((m) => m.matchId === "demo");
  assert.ok(demo, "demo match must exist");

  const since = Math.max(0, demo.lastSeq - 3);
  const ballsRes = await jsonFetch(`/api/matches/demo/balls?since=${since}`);
  assert.equal(ballsRes.status, 200);
  const balls = ballsRes.body.balls as Array<{ seq: number; type: string }>;
  assert.ok(Array.isArray(balls), "balls must be an array");
  for (let i = 1; i < balls.length; i++) {
    assert.ok(balls[i].seq > balls[i - 1].seq, "ball seq must strictly increase");
  }
  console.log(`PASS: GET /api/matches & /api/matches/demo/balls?since=${since}`);

  // 5. Ask the match (grounded + refusal)
  const askTop = await jsonFetch("/api/matches/demo/ask", {
    method: "POST",
    body: JSON.stringify({ question: "Who is the top scorer?" }),
  });
  assert.equal(askTop.status, 200);
  assert.equal(typeof askTop.body.answer, "string");

  const askWeather = await jsonFetch("/api/matches/demo/ask", {
    method: "POST",
    body: JSON.stringify({ question: "What is the weather tomorrow?" }),
  });
  assert.equal(askWeather.status, 200);
  assert.match(String(askWeather.body.answer), /only answer|don't have enough data/i);
  console.log("PASS: POST /api/matches/demo/ask (grounded + refusal)");

  // 6. Chat moderation (422) + rate limit (5/10s -> 429)
  const abusive = await jsonFetch("/api/matches/demo/chat", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: "You are an idiot loser" }),
  });
  assert.equal(abusive.status, 422, "Abusive chat must return 422");

  // Note: abusive request already consumed 1 slot in the 5/10s window -> send 4 clean + 1 extra
  for (let i = 0; i < 4; i++) {
    const okMsg = await jsonFetch("/api/matches/demo/chat", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: `Go India! #${i + 1}` }),
    });
    assert.equal(okMsg.status, 201, `Clean chat #${i + 1} should return 201`);
  }
  const rateLimited = await jsonFetch("/api/matches/demo/chat", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: "6th message in 10s" }),
  });
  assert.equal(rateLimited.status, 429, "6th message within 10s must return 429");
  console.log("PASS: POST /api/matches/demo/chat moderation (422) & rate limit (429)");

  // 7. WebSocket 50-client fan-out + replay check
  const replaySince = Math.max(0, demo.lastSeq - 2);
  const arrivals = new Map<number, number[]>();
  const sockets: WebSocket[] = [];

  await new Promise<void>((resolve, reject) => {
    let opened = 0;
    let targetSeq: number | null = null;
    const timeout = setTimeout(() => {
      reject(new Error("Timed out waiting for 50 WS clients to receive live ball"));
    }, 15_000);

    for (let i = 0; i < CLIENT_COUNT; i++) {
      const ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${replaySince}`);
      sockets.push(ws);
      const seenSeqs: number[] = [];

      ws.on("open", () => {
        opened += 1;
      });

      ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
        if (msg.type === "ball" && typeof msg.seq === "number") {
          if (seenSeqs.length > 0 && msg.seq <= seenSeqs[seenSeqs.length - 1]) {
            clearTimeout(timeout);
            reject(new Error(`Out-of-order/duplicate seq on client ${i}: ${msg.seq}`));
            return;
          }
          seenSeqs.push(msg.seq);

          if (msg.seq > demo.lastSeq) {
            if (targetSeq === null) targetSeq = msg.seq;
            if (msg.seq === targetSeq) {
              const list = arrivals.get(targetSeq) ?? [];
              list.push(Date.now());
              arrivals.set(targetSeq, list);

              if (list.length === CLIENT_COUNT) {
                clearTimeout(timeout);
                const spreadMs = Math.max(...list) - Math.min(...list);
                console.log(
                  `PASS: ${CLIENT_COUNT} WS clients received ball seq=${targetSeq} (spread: ${spreadMs}ms, opened: ${opened})`
                );
                assert.ok(spreadMs <= 1000, `Fan-out spread ${spreadMs}ms exceeded 1000ms`);
                resolve();
              }
            }
          }
        }
      });

      ws.on("error", (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    }
  });

  for (const ws of sockets) ws.close();
  console.log("ALL LIVE CONTRACT CHECKS PASSED!");
};

run().catch((err) => {
  console.error("LIVE VERIFICATION FAILED:", err);
  process.exit(1);
});
