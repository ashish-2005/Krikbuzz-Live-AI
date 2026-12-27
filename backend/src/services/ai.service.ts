import { env } from "../config/env.js";
import { Ball, IBall } from "../models/Ball.js";
import { Match, TeamSide } from "../models/Match.js";
import {
  computeMatchStats,
  InningsStats,
  MatchStats,
} from "./match.service.js";
import { wsHub } from "../websocket/wsHub.js";

const DEFAULT_MODELS = {
  gemini: "gemini-3.5-flash-lite",
  groq: "llama-3.1-8b-instant",
  openrouter: "google/gemini-2.0-flash-001",
} as const;

const REFUSAL_MESSAGE =
  "I can only answer questions using the stored data for this match, and I don't have enough data to answer that.";

const ABUSIVE_PATTERNS: readonly RegExp[] = [
  /\b(fuck|fucking|fucker|shit|bullshit|bitch|bastard|asshole|dick|pussy|cunt|whore|slut)\b/i,
  /\b(idiot|moron|loser|stupid\s+idiot|kill\s+yourself|kys|die\s+you|rape)\b/i,
  /\b(madarchod|behenchod|bhosdike|chutiya|gaandu|harami|randi|mc|bc)\b/i,
  /\b(hate\s+you\s+all|go\s+die|threat\s+to\s+kill)\b/i,
];

let llmPausedUntil = 0;
const LLM_COOLDOWN_MS = 60_000;

const hasLlmKey = (): boolean => Boolean(env.LLM_API_KEY && env.LLM_API_KEY.trim().length > 0);

const isLlmPaused = (): boolean => Date.now() < llmPausedUntil;

const pauseLlm = (provider: string, status: number): void => {
  llmPausedUntil = Date.now() + LLM_COOLDOWN_MS;
  console.warn(
    `${provider} rate limit (${status}): pausing LLM calls for ${LLM_COOLDOWN_MS / 1000}s and using fallback responses.`
  );
};

const shouldGenerateAiCommentary = (ball: IBall): boolean => {
  const isOverEnd = ball.isLegal && ball.legalBallsAfter > 0 && ball.legalBallsAfter % 6 === 0;
  return (
    ball.isWicket ||
    ball.runsBat === 6 ||
    ball.runsBat === 4 ||
    ball.extrasType === "noball" ||
    isOverEnd
  );
};

const callLlm = async (
  systemPrompt: string,
  userPrompt: string,
  options?: { temperature?: number; maxTokens?: number; timeoutMs?: number }
): Promise<string | null> => {
  if (!hasLlmKey() || isLlmPaused()) {
    return null;
  }

  const provider = env.LLM_PROVIDER;
  const apiKey = env.LLM_API_KEY!.trim();
  const model = env.LLM_MODEL?.trim() || DEFAULT_MODELS[provider];
  const temperature = options?.temperature ?? 0.2;
  const maxTokens = options?.maxTokens ?? 180;
  const timeoutMs = options?.timeoutMs ?? 8000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: userPrompt }],
            },
          ],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
          },
        }),
      });

      if (!res.ok) {
        if (res.status === 429) {
          pauseLlm("Gemini", 429);
          return null;
        }
        const errBody = await res.text().catch(() => "");
        console.warn(`Gemini LLM error (${res.status}):`, errBody.slice(0, 220));
        return null;
      }

      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text || null;
    }

    // OpenAI-compatible path for Groq / OpenRouter
    const endpoint =
      provider === "groq"
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://openrouter.ai/api/v1/chat/completions";

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      if (res.status === 429) {
        pauseLlm(provider, 429);
      }
      return null;
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Generates a grounded one-line AI commentary for a delivery WITHOUT blocking the live feed.
 * Persists `aiCommentary` on the Ball document and broadcasts a patch event over WebSocket.
 */
export const generateBallCommentaryAsync = (ball: IBall): void => {
  if (!hasLlmKey() || isLlmPaused() || !shouldGenerateAiCommentary(ball)) {
    return;
  }

  void (async () => {
    const ballFacts = {
      over: `${ball.over - 1}.${ball.ballInOver}`,
      batter: ball.batter,
      bowler: ball.bowler,
      runsBat: ball.runsBat,
      runsExtra: ball.runsExtra,
      runsTotal: ball.runsTotal,
      extrasType: ball.extrasType,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      dismissedPlayer: ball.dismissedPlayer,
      scoreAfter: `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`,
      oversAfter: ball.scoreAfter.overs,
    };

    const text = await callLlm(
      "You are an energetic cricket commentator. Write EXACTLY one short exciting sentence (max 22 words) describing ONLY the ball data provided. Do NOT invent shots, speeds, players, stadium details, or numbers not in the data.",
      JSON.stringify(ballFacts),
      { temperature: 0.4, maxTokens: 60, timeoutMs: 6000 }
    );

    if (!text) return;

    const singleLine = text.replace(/\s+/g, " ").trim().slice(0, 220);

    await Ball.updateOne(
      { matchId: ball.matchId, seq: ball.seq },
      { $set: { aiCommentary: singleLine } }
    );

    wsHub.broadcast(ball.matchId, {
      type: "commentary",
      matchId: ball.matchId,
      seq: ball.seq,
      aiCommentary: singleLine,
    });
  })().catch((err) => {
    console.error("Async AI commentary error:", err);
  });
};

const getActiveInningsStats = (stats: MatchStats): InningsStats => {
  return (
    stats.innings.find((inn) => inn.innings === stats.currentInnings) ??
    stats.innings[0]
  );
};

const answerDeterministically = (
  question: string,
  stats: MatchStats
): string | null => {
  const q = question.toLowerCase().trim();
  const current = getActiveInningsStats(stats);
  const allBatters = stats.innings.flatMap((i) => i.batters);
  const allBowlers = stats.innings.flatMap((i) => i.bowlers);

  // Refuse clearly unanswerable/external questions immediately
  if (
    /\b(weather|rain|pitch\s+report|umpire|ticket|salary|wife|age|height|born|career|history|world\s+cup|next\s+match|tomorrow|yesterday|who\s+will\s+win|predict|probability|odds|bet|stock|president|capital)\b/i.test(
      q
    )
  ) {
    return REFUSAL_MESSAGE;
  }

  if (stats.totalBallsRecorded === 0) {
    return "No deliveries have been bowled in the current match cycle yet.";
  }

  if (/\b(top\s*scorer|highest\s*run|most\s*run|leading\s*run|best\s*bat)\b/i.test(q)) {
    const sorted = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
    const top = sorted[0];
    if (!top) return REFUSAL_MESSAGE;
    return `${top.name} is the top scorer with ${top.runs} runs off ${top.balls} ball${top.balls === 1 ? "" : "s"} (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`;
  }

  if (/\b(top\s*wicket|most\s*wicket|leading\s*wicket|best\s*bowl|highest\s*wicket)\b/i.test(q)) {
    const sorted = [...allBowlers].sort(
      (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
    );
    const top = sorted[0];
    if (!top || top.wickets === 0) {
      return "No bowler has taken a wicket yet in this match.";
    }
    return `${top.name} is the leading wicket-taker with ${top.wickets} wicket${top.wickets === 1 ? "" : "s"} for ${top.runsConceded} runs in ${top.overs} overs (econ ${top.economy}).`;
  }

  if (/\b(current\s*score|score|how\s+many\s+runs|what\s+is\s+the\s+score|overs|run\s*rate)\b/i.test(q)) {
    const battingName = stats.teams[stats.score.battingTeam].name;
    const targetPart =
      stats.score.target !== null ? ` Target: ${stats.score.target}.` : "";
    const resultPart = stats.resultText ? ` Result: ${stats.resultText}.` : "";
    return `${battingName} are ${stats.score.runs}/${stats.score.wickets} in ${stats.score.overs} overs (RR ${stats.score.runRate}).${targetPart}${resultPart}`;
  }

  if (/\b(extra|wide|no\s*ball|bye|leg\s*bye)\b/i.test(q)) {
    const e = current.extras;
    return `Innings ${current.innings} has ${e.total} extras (${e.wides} wides, ${e.noBalls} no-balls, ${e.byes} byes, ${e.legByes} leg-byes).`;
  }

  if (/\b(fall\s+of\s+wicket|fow|wickets?\s+fallen|who\s+is\s+out)\b/i.test(q)) {
    if (current.fallOfWickets.length === 0) {
      return `No wickets have fallen in innings ${current.innings} yet.`;
    }
    const list = current.fallOfWickets
      .map((f) => `${f.score} (${f.player}, ${f.over} ov)`)
      .join(", ");
    return `Fall of wickets in innings ${current.innings}: ${list}.`;
  }

  if (/\b(recent\s+balls|last\s+over|last\s+few\s+balls)\b/i.test(q)) {
    if (current.recentBalls.length === 0) {
      return "No balls bowled in the current innings yet.";
    }
    return `Recent deliveries in innings ${current.innings}: ${current.recentBalls.join(" ")}.`;
  }

  // Check if user asks about a specific batter or bowler present in stored data
  for (const batter of allBatters) {
    const lastName = batter.name.split(" ").pop()?.toLowerCase() ?? "";
    if (lastName.length >= 3 && q.includes(lastName)) {
      const status = batter.isOut ? `out (${batter.dismissal})` : "not out";
      return `${batter.name}: ${batter.runs} runs off ${batter.balls} balls (${batter.fours}x4, ${batter.sixes}x6, SR ${batter.strikeRate}), ${status}.`;
    }
  }

  for (const bowler of allBowlers) {
    const lastName = bowler.name.split(" ").pop()?.toLowerCase() ?? "";
    if (lastName.length >= 3 && q.includes(lastName)) {
      return `${bowler.name}: ${bowler.wickets}/${bowler.runsConceded} in ${bowler.overs} overs (economy ${bowler.economy}, ${bowler.wides} wides, ${bowler.noBalls} no-balls).`;
    }
  }

  return null;
};

/**
 * Grounded "Ask the Match" Q&A.
 * Uses ONLY deterministic match statistics computed from stored MongoDB Ball documents.
 * Never invents numbers and refuses questions that the match data cannot answer.
 */
export const answerMatchQuestion = async (
  matchId: string,
  question: string
): Promise<{ answer: string; grounded: boolean; source: "deterministic" | "llm" }> => {
  const stats = await computeMatchStats(matchId);

  const deterministicAnswer = answerDeterministically(question, stats);
  if (deterministicAnswer !== null) {
    return {
      answer: deterministicAnswer,
      grounded: true,
      source: "deterministic",
    };
  }

  if (!hasLlmKey()) {
    return {
      answer: REFUSAL_MESSAGE,
      grounded: true,
      source: "deterministic",
    };
  }

  const groundedContext = {
    title: stats.title,
    venue: stats.venue,
    status: stats.status,
    currentInnings: stats.currentInnings,
    teams: {
      home: stats.teams.home.name,
      away: stats.teams.away.name,
    },
    score: stats.score,
    resultText: stats.resultText,
    innings: stats.innings.map((inn) => ({
      innings: inn.innings,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: inn.extras,
      topScorer: inn.topScorer,
      topWicketTaker: inn.topWicketTaker,
      batters: inn.batters,
      bowlers: inn.bowlers,
      fallOfWickets: inn.fallOfWickets,
      recentBalls: inn.recentBalls,
    })),
  };

  const llmAnswer = await callLlm(
    `You are "Ask the Match" for Krikbuzz Live AI.
Strict rules:
1. Answer ONLY using facts and numbers explicitly present in the provided JSON match data.
2. NEVER invent, estimate, extrapolate, or assume any number, player, stat, or external fact.
3. If the question cannot be answered from the JSON data (weather, future winner, predictions, biographies, unrelated topics, missing stats), reply EXACTLY with: "${REFUSAL_MESSAGE}"
4. Keep answers concise (1-2 sentences).`,
    `MATCH DATA:\n${JSON.stringify(groundedContext)}\n\nQUESTION: ${question}`,
    { temperature: 0, maxTokens: 160, timeoutMs: 8000 }
  );

  return {
    answer: llmAnswer || REFUSAL_MESSAGE,
    grounded: true,
    source: llmAnswer ? "llm" : "deterministic",
  };
};

/**
 * AI + deterministic moderation for fan chat.
 * Returns { allowed: false, reason } for abusive/harassing content -> controller returns HTTP 422.
 */
export const moderateChatMessage = async (
  text: string
): Promise<{ allowed: boolean; reason?: string }> => {
  const cleaned = text.trim();

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        allowed: false,
        reason: "Message blocked by moderation: abusive or inappropriate language.",
      };
    }
  }

  if (hasLlmKey()) {
    const verdict = await callLlm(
      'You are a strict chat moderator for a live sports app. Reply with ONLY "ALLOW" or "BLOCK". Block hate speech, slurs, harassment, threats, explicit abuse, or spam scams. Allow normal cricket banter, cheering, criticism of shots/tactics, and emojis.',
      cleaned,
      { temperature: 0, maxTokens: 10, timeoutMs: 4000 }
    );

    if (verdict && verdict.toUpperCase().includes("BLOCK")) {
      return {
        allowed: false,
        reason: "Message blocked by AI moderation for violating community guidelines.",
      };
    }
  }

  return { allowed: true };
};

/**
 * G2: Generates an AI innings summary with exactly 3 highlights when an innings finishes.
 */
export const generateAndSaveInningsSummary = async (params: {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  battingTeam: TeamSide;
  runs: number;
  wickets: number;
  overs: string;
}): Promise<void> => {
  const stats = await computeMatchStats(params.matchId);
  const innStats = stats.innings.find((i) => i.innings === params.innings);
  if (!innStats) return;

  const teamName = stats.teams[params.battingTeam].name;
  const fallbackHighlights = [
    `${teamName} finished on ${params.runs}/${params.wickets} in ${params.overs} overs (RR ${innStats.runRate}).`,
    innStats.topScorer
      ? `Top scorer: ${innStats.topScorer.name} with ${innStats.topScorer.runs} (${innStats.topScorer.balls} balls).`
      : "No individual batting milestone recorded.",
    innStats.topWicketTaker && innStats.topWicketTaker.wickets > 0
      ? `Best bowling: ${innStats.topWicketTaker.name} took ${innStats.topWicketTaker.wickets}/${innStats.topWicketTaker.runsConceded}.`
      : `Extras contributed ${innStats.extras.total} run(s) to the total.`,
  ];

  let summary = `${teamName} posted ${params.runs}/${params.wickets} in ${params.overs} overs.`;
  let highlights = fallbackHighlights;

  if (hasLlmKey()) {
    const raw = await callLlm(
      'Write a concise cricket innings summary JSON object with keys "summary" (1 sentence) and "highlights" (array of exactly 3 short bullet strings). Use ONLY the provided stats. Return valid JSON only.',
      JSON.stringify({
        teamName,
        innings: params.innings,
        runs: params.runs,
        wickets: params.wickets,
        overs: params.overs,
        runRate: innStats.runRate,
        topScorer: innStats.topScorer,
        topWicketTaker: innStats.topWicketTaker,
        extras: innStats.extras,
      }),
      { temperature: 0.2, maxTokens: 200, timeoutMs: 8000 }
    );

    if (raw) {
      try {
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as {
            summary?: string;
            highlights?: string[];
          };
          if (typeof parsed.summary === "string" && parsed.summary.trim()) {
            summary = parsed.summary.trim();
          }
          if (
            Array.isArray(parsed.highlights) &&
            parsed.highlights.length >= 3
          ) {
            highlights = parsed.highlights
              .slice(0, 3)
              .map((h) => String(h).trim())
              .filter(Boolean);
          }
        }
      } catch {
        // Keep deterministic fallback highlights
      }
    }
  }

  const entry = {
    innings: params.innings,
    battingTeam: params.battingTeam,
    runs: params.runs,
    wickets: params.wickets,
    overs: params.overs,
    summary,
    highlights: highlights.slice(0, 3),
    generatedAt: new Date(),
  };

  await Match.updateOne(
    { matchId: params.matchId, cycle: params.cycle },
    {
      $pull: { inningsSummaries: { innings: params.innings } },
    }
  );
  await Match.updateOne(
    { matchId: params.matchId, cycle: params.cycle },
    {
      $push: { inningsSummaries: entry },
    }
  );

  wsHub.broadcast(params.matchId, {
    type: "innings_summary",
    matchId: params.matchId,
    summary: entry,
  });
};
