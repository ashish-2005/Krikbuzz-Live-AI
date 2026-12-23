import { Ball, IBall } from "../models/Ball.js";
import { IMatch, Match } from "../models/Match.js";
import { AppError } from "../utils/errors.js";
import { calculateRunRate, formatOvers } from "../utils/cricket.js";

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface InningsStats {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: {
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
    total: number;
  };
  batters: BatterStat[];
  bowlers: BowlerStat[];
  topScorer: BatterStat | null;
  topWicketTaker: BowlerStat | null;
  fallOfWickets: Array<{
    wicketNumber: number;
    score: string;
    over: string;
    player: string;
    wicketType: string | null;
  }>;
  recentBalls: string[];
}

export interface MatchStats {
  matchId: string;
  cycle: number;
  title: string;
  venue: string;
  status: string;
  format: string;
  oversLimit: number;
  teams: IMatch["teams"];
  currentInnings: 1 | 2;
  lastSeq: number;
  score: IMatch["score"];
  resultText: string | null;
  innings: InningsStats[];
  totalBallsRecorded: number;
}

export const normalizeMatchId = (id: string): string => id.trim().toLowerCase();

export const getMatchOrThrow = async (matchId: string): Promise<IMatch> => {
  const normalized = normalizeMatchId(matchId);
  const match = await Match.findOne({ matchId: normalized });
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`);
  }
  return match;
};

export const listMatches = async () => {
  return Match.find().sort({ status: 1, updatedAt: -1 }).lean();
};

export const getBallsSince = async (
  matchId: string,
  sinceSeq = 0,
  limit = 200
) => {
  const normalized = normalizeMatchId(matchId);
  await getMatchOrThrow(normalized);

  const safeSince = Number.isFinite(sinceSeq) && sinceSeq >= 0 ? Math.floor(sinceSeq) : 0;
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 1000);

  return Ball.find({
    matchId: normalized,
    seq: { $gt: safeSince },
  })
    .sort({ seq: 1 })
    .limit(safeLimit)
    .lean();
};

const formatBallBadge = (ball: IBall): string => {
  if (ball.isWicket) return "W";
  if (ball.extrasType === "wide") return `${ball.runsTotal}wd`;
  if (ball.extrasType === "noball") return `${ball.runsTotal}nb`;
  if (ball.extrasType === "bye") return `${ball.runsTotal}b`;
  if (ball.extrasType === "legbye") return `${ball.runsTotal}lb`;
  return String(ball.runsBat);
};

const aggregateInnings = (inningsNum: 1 | 2, balls: IBall[]): InningsStats => {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 };

  const batterMap = new Map<string, BatterStat>();
  const bowlerMap = new Map<string, BowlerStat>();
  const fallOfWickets: InningsStats["fallOfWickets"] = [];

  const getBatter = (name: string): BatterStat => {
    let b = batterMap.get(name);
    if (!b) {
      b = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
      };
      batterMap.set(name, b);
    }
    return b;
  };

  const getBowler = (name: string): BowlerStat => {
    let b = bowlerMap.get(name);
    if (!b) {
      b = {
        name,
        legalBalls: 0,
        overs: "0.0",
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
      };
      bowlerMap.set(name, b);
    }
    return b;
  };

  for (const ball of balls) {
    runs += ball.runsTotal;
    if (ball.isLegal) {
      legalBalls += 1;
    }

    if (ball.extrasType === "wide") {
      extras.wides += ball.runsExtra;
      extras.total += ball.runsExtra;
    } else if (ball.extrasType === "noball") {
      extras.noBalls += ball.runsExtra;
      extras.total += ball.runsExtra;
    } else if (ball.extrasType === "bye") {
      extras.byes += ball.runsExtra;
      extras.total += ball.runsExtra;
    } else if (ball.extrasType === "legbye") {
      extras.legByes += ball.runsExtra;
      extras.total += ball.runsExtra;
    }

    const batter = getBatter(ball.batter);
    // Ensure non-striker appears once on field
    getBatter(ball.nonStriker);

    if (ball.extrasType !== "wide") {
      batter.balls += 1;
    }
    batter.runs += ball.runsBat;
    if (ball.runsBat === 4) batter.fours += 1;
    if (ball.runsBat === 6) batter.sixes += 1;

    const bowler = getBowler(ball.bowler);
    if (ball.isLegal) {
      bowler.legalBalls += 1;
    }
    if (ball.extrasType === "wide") {
      bowler.wides += 1;
      bowler.runsConceded += ball.runsExtra;
    } else if (ball.extrasType === "noball") {
      bowler.noBalls += 1;
      bowler.runsConceded += ball.runsExtra + ball.runsBat;
    } else if (ball.extrasType === "none") {
      bowler.runsConceded += ball.runsBat;
    }

    if (ball.isWicket) {
      wickets += 1;
      const outPlayerName = ball.dismissedPlayer || ball.batter;
      const outBatter = getBatter(outPlayerName);
      outBatter.isOut = true;
      outBatter.dismissal = `${ball.wicketType || "out"} b ${ball.bowler}`;

      if (ball.wicketType !== "run_out") {
        bowler.wickets += 1;
      }

      fallOfWickets.push({
        wicketNumber: wickets,
        score: `${runs}/${wickets}`,
        over: formatOvers(legalBalls),
        player: outPlayerName,
        wicketType: ball.wicketType,
      });
    }
  }

  const batters = Array.from(batterMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(2)) : 0,
  }));

  const bowlers = Array.from(bowlerMap.values()).map((b) => ({
    ...b,
    overs: formatOvers(b.legalBalls),
    economy: calculateRunRate(b.runsConceded, b.legalBalls),
  }));

  const topScorer =
    batters.length > 0
      ? [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0]
      : null;

  const topWicketTaker =
    bowlers.length > 0
      ? [...bowlers].sort(
          (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
        )[0]
      : null;

  return {
    innings: inningsNum,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    batters,
    bowlers,
    topScorer,
    topWicketTaker,
    fallOfWickets,
    recentBalls: balls.slice(-12).map(formatBallBadge),
  };
};

export const computeMatchStats = async (matchId: string): Promise<MatchStats> => {
  const match = await getMatchOrThrow(matchId);
  const balls = (await Ball.find({
    matchId: match.matchId,
    cycle: match.cycle,
  })
    .sort({ seq: 1 })
    .lean()) as unknown as IBall[];

  const innings1Balls = balls.filter((b) => b.innings === 1);
  const innings2Balls = balls.filter((b) => b.innings === 2);

  const inningsStats: InningsStats[] = [aggregateInnings(1, innings1Balls)];
  if (innings2Balls.length > 0 || match.currentInnings === 2) {
    inningsStats.push(aggregateInnings(2, innings2Balls));
  }

  return {
    matchId: match.matchId,
    cycle: match.cycle,
    title: match.title,
    venue: match.venue,
    status: match.status,
    format: match.format,
    oversLimit: match.oversLimit,
    teams: match.teams,
    currentInnings: match.currentInnings,
    lastSeq: match.lastSeq,
    score: match.score,
    resultText: match.resultText,
    innings: inningsStats,
    totalBallsRecorded: balls.length,
  };
};

export const serializeBallEvent = (ball: IBall) => ({
  type: "ball" as const,
  matchId: ball.matchId,
  cycle: ball.cycle,
  seq: ball.seq,
  innings: ball.innings,
  over: ball.over,
  ballInOver: ball.ballInOver,
  legalBallsAfter: ball.legalBallsAfter,
  isLegal: ball.isLegal,
  extrasType: ball.extrasType,
  runsBat: ball.runsBat,
  runsExtra: ball.runsExtra,
  runsTotal: ball.runsTotal,
  isWicket: ball.isWicket,
  wicketType: ball.wicketType,
  batter: ball.batter,
  nonStriker: ball.nonStriker,
  bowler: ball.bowler,
  dismissedPlayer: ball.dismissedPlayer,
  scoreAfter: ball.scoreAfter,
  commentary: ball.commentary,
  aiCommentary: ball.aiCommentary,
  eventTimestamp: ball.eventTimestamp,
});
