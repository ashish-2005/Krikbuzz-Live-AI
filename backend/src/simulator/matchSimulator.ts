import { env } from "../config/env.js";
import { DEMO_MATCH_ID } from "../config/seed.js";
import { Ball, ExtrasType, IBall, WicketType } from "../models/Ball.js";
import { Match, TeamSide } from "../models/Match.js";
import {
  getMatchOrThrow,
  normalizeMatchId,
  serializeBallEvent,
} from "../services/match.service.js";
import { calculateRunRate, formatOvers } from "../utils/cricket.js";
import { wsHub } from "../websocket/wsHub.js";

const TEAMS = {
  home: {
    name: "India",
    batters: [
      "R. Sharma",
      "Y. Jaiswal",
      "V. Kohli",
      "S. Yadav",
      "R. Pant",
      "H. Pandya",
      "R. Jadeja",
      "A. Patel",
      "K. Yadav",
      "J. Bumrah",
      "M. Siraj",
    ],
    bowlers: [
      "J. Bumrah",
      "M. Siraj",
      "H. Pandya",
      "A. Patel",
      "K. Yadav",
      "R. Jadeja",
    ],
  },
  away: {
    name: "Australia",
    batters: [
      "T. Head",
      "D. Warner",
      "M. Marsh",
      "S. Smith",
      "G. Maxwell",
      "M. Stoinis",
      "J. Inglis",
      "P. Cummins",
      "M. Starc",
      "A. Zampa",
      "J. Hazlewood",
    ],
    bowlers: [
      "M. Starc",
      "J. Hazlewood",
      "P. Cummins",
      "A. Zampa",
      "G. Maxwell",
      "M. Stoinis",
    ],
  },
} as const;

interface SimulatorState {
  striker: string;
  nonStriker: string;
  bowler: string;
  lastBowler: string | null;
  dismissed: Set<string>;
  nextBatterIdx: number;
  currentOverIdx: number; // 0-indexed completed overs
  currentCycle: number;
  currentInnings: 1 | 2;
  battingTeam: TeamSide;
  bowlingTeam: TeamSide;
  firstInningsRuns: number | null;
}

export interface SimulatorHooks {
  onBallPersisted?: (ball: IBall) => void;
  onOverCompleted?: (params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    completedOver: number;
  }) => Promise<void>;
  onInningsCompleted?: (params: {
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    battingTeam: TeamSide;
    runs: number;
    wickets: number;
    overs: string;
  }) => Promise<void>;
}

interface DeliveryOutcome {
  isLegal: boolean;
  extrasType: ExtrasType;
  runsBat: number;
  runsExtra: number;
  isWicket: boolean;
  wicketType: WicketType | null;
}

const WICKET_TYPES: readonly WicketType[] = [
  "caught",
  "bowled",
  "lbw",
  "caught",
  "run_out",
  "stumped",
];

const pickRandom = <T,>(arr: readonly T[]): T =>
  arr[Math.floor(Math.random() * arr.length)];

const generateDeliveryOutcome = (): DeliveryOutcome => {
  const roll = Math.random();

  if (roll < 0.045) {
    return {
      isLegal: false,
      extrasType: "wide",
      runsBat: 0,
      runsExtra: 1,
      isWicket: false,
      wicketType: null,
    };
  }
  if (roll < 0.07) {
    const batOnNoBall = Math.random() < 0.35 ? pickRandom([1, 2, 4]) : 0;
    return {
      isLegal: false,
      extrasType: "noball",
      runsBat: batOnNoBall,
      runsExtra: 1,
      isWicket: false,
      wicketType: null,
    };
  }
  if (roll < 0.09) {
    return {
      isLegal: true,
      extrasType: Math.random() < 0.5 ? "bye" : "legbye",
      runsBat: 0,
      runsExtra: pickRandom([1, 2]),
      isWicket: false,
      wicketType: null,
    };
  }
  if (roll < 0.145) {
    return {
      isLegal: true,
      extrasType: "none",
      runsBat: 0,
      runsExtra: 0,
      isWicket: true,
      wicketType: pickRandom(WICKET_TYPES),
    };
  }
  if (roll < 0.44) {
    return {
      isLegal: true,
      extrasType: "none",
      runsBat: 0,
      runsExtra: 0,
      isWicket: false,
      wicketType: null,
    };
  }
  if (roll < 0.72) {
    return {
      isLegal: true,
      extrasType: "none",
      runsBat: 1,
      runsExtra: 0,
      isWicket: false,
      wicketType: null,
    };
  }
  if (roll < 0.84) {
    return {
      isLegal: true,
      extrasType: "none",
      runsBat: 2,
      runsExtra: 0,
      isWicket: false,
      wicketType: null,
    };
  }
  if (roll < 0.93) {
    return {
      isLegal: true,
      extrasType: "none",
      runsBat: 4,
      runsExtra: 0,
      isWicket: false,
      wicketType: null,
    };
  }
  return {
    isLegal: true,
    extrasType: "none",
    runsBat: 6,
    runsExtra: 0,
    isWicket: false,
    wicketType: null,
  };
};

const buildFallbackCommentary = (params: {
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  outcome: DeliveryOutcome;
  dismissedPlayer: string | null;
}): string => {
  const { over, ballInOver, batter, bowler, outcome, dismissedPlayer } = params;
  const label = `${over - 1}.${ballInOver}`;

  if (outcome.isWicket) {
    return `${label} WICKET! ${dismissedPlayer ?? batter} is out (${outcome.wicketType?.replace("_", " ")}) off ${bowler}!`;
  }
  if (outcome.extrasType === "wide") {
    return `${label} Wide ball from ${bowler}, 1 extra run.`;
  }
  if (outcome.extrasType === "noball") {
    return outcome.runsBat > 0
      ? `${label} No-ball from ${bowler}! ${batter} picks up ${outcome.runsBat} off the bat.`
      : `${label} No-ball from ${bowler}, extra run added.`;
  }
  if (outcome.extrasType === "bye" || outcome.extrasType === "legbye") {
    return `${label} ${outcome.runsExtra} ${outcome.extrasType} run(s) taken by ${batter}.`;
  }
  if (outcome.runsBat === 6) {
    return `${label} SIX! ${batter} launches ${bowler} over the ropes!`;
  }
  if (outcome.runsBat === 4) {
    return `${label} FOUR! Crisp boundary by ${batter} off ${bowler}.`;
  }
  if (outcome.runsBat === 0) {
    return `${label} Dot ball. Tight delivery from ${bowler} to ${batter}.`;
  }
  return `${label} ${batter} works ${bowler} for ${outcome.runsBat} run${outcome.runsBat > 1 ? "s" : ""}.`;
};

const pickNextBowler = (
  bowlingTeam: TeamSide,
  lastBowler: string | null
): string => {
  const bowlers = TEAMS[bowlingTeam].bowlers;
  const candidates = bowlers.filter((b) => b !== lastBowler);
  return pickRandom(candidates);
};

class MatchSimulator {
  private states = new Map<string, SimulatorState>();
  private locks = new Map<string, Promise<unknown>>();
  private timers = new Map<string, NodeJS.Timeout>();
  private hooks: SimulatorHooks = {};

  public setHooks(hooks: SimulatorHooks): void {
    this.hooks = hooks;
  }

  public startDemoLoop(): void {
    if (!env.ENABLE_SIMULATOR) {
      console.log("Demo simulator disabled via ENABLE_SIMULATOR=false");
      return;
    }

    if (this.timers.has(DEMO_MATCH_ID)) {
      return;
    }

    const intervalMs = Math.min(Math.max(env.SIMULATOR_INTERVAL_MS, 500), 3000);
    const timer = setInterval(() => {
      void this.simulateNextBall(DEMO_MATCH_ID).catch((err) => {
        console.error("Demo simulator tick error:", err);
      });
    }, intervalMs);

    this.timers.set(DEMO_MATCH_ID, timer);
    console.log(
      `Demo match simulator started for '${DEMO_MATCH_ID}' (every ${intervalMs}ms, looping forever).`
    );
  }

  public stopAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }

  public async simulateNextBall(matchId: string) {
    const normalized = normalizeMatchId(matchId);
    return this.withLock(normalized, () => this.stepMatch(normalized));
  }

  private withLock<T>(matchId: string, task: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(matchId) ?? Promise.resolve();
    const next = prev.then(task, task);
    this.locks.set(
      matchId,
      next.catch(() => undefined)
    );
    return next;
  }

  private async loadOrRecoverState(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    battingTeam: TeamSide,
    bowlingTeam: TeamSide,
    legalBalls: number
  ): Promise<SimulatorState> {
    const existing = this.states.get(matchId);
    if (
      existing &&
      existing.currentCycle === cycle &&
      existing.currentInnings === innings
    ) {
      return existing;
    }

    const batterList = TEAMS[battingTeam].batters;
    const prevBalls = (await Ball.find({ matchId, cycle, innings })
      .sort({ seq: 1 })
      .lean()) as unknown as IBall[];

    const dismissed = new Set<string>();
    let striker: string = batterList[0];
    let nonStriker: string = batterList[1];
    let nextBatterIdx = 2;
    let bowler: string = TEAMS[bowlingTeam].bowlers[0];
    let lastBowler: string | null = null;
    let currentOverIdx = Math.floor(legalBalls / 6);

    for (const ball of prevBalls) {
      striker = ball.batter;
      nonStriker = ball.nonStriker;
      bowler = ball.bowler;

      if (ball.isWicket) {
        const outName = ball.dismissedPlayer || ball.batter;
        dismissed.add(outName);
        if (nextBatterIdx < batterList.length) {
          const incoming = batterList[nextBatterIdx++];
          if (outName === striker) striker = incoming;
          else nonStriker = incoming;
        }
      }

      if ((ball.runsBat + (ball.extrasType === "bye" || ball.extrasType === "legbye" ? ball.runsExtra : 0)) % 2 === 1) {
        [striker, nonStriker] = [nonStriker, striker];
      }

      if (ball.isLegal && ball.legalBallsAfter % 6 === 0) {
        [striker, nonStriker] = [nonStriker, striker];
        lastBowler = bowler;
        bowler = pickNextBowler(bowlingTeam, lastBowler);
      }
    }

    let firstInningsRuns: number | null = null;
    if (innings === 2) {
      const lastInn1 = await Ball.findOne({ matchId, cycle, innings: 1 })
        .sort({ seq: -1 })
        .lean();
      firstInningsRuns = lastInn1?.scoreAfter.runs ?? 0;
    }

    const state: SimulatorState = {
      striker,
      nonStriker,
      bowler,
      lastBowler,
      dismissed,
      nextBatterIdx,
      currentOverIdx,
      currentCycle: cycle,
      currentInnings: innings,
      battingTeam,
      bowlingTeam,
      firstInningsRuns,
    };

    this.states.set(matchId, state);
    return state;
  }

  private async stepMatch(
    matchId: string
  ): Promise<ReturnType<typeof serializeBallEvent>> {
    const match = await getMatchOrThrow(matchId);

    // If a demo cycle finished previously, seamlessly loop into a fresh cycle while keeping seq monotonic!
    if (match.status === "completed") {
      match.cycle += 1;
      match.currentInnings = 1;
      match.status = "live";
      match.resultText = null;
      match.inningsSummaries = [];
      match.score = {
        battingTeam: "home",
        bowlingTeam: "away",
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        overs: "0.0",
        runRate: 0,
        target: null,
        currentOver: 1,
        ballInOver: 0,
      };
      await match.save();
      this.states.delete(matchId);

      wsHub.broadcast(matchId, {
        type: "score_update",
        matchId,
        cycle: match.cycle,
        currentInnings: match.currentInnings,
        score: match.score,
        status: match.status,
        resultText: null,
      });
    }

    if (match.status === "upcoming") {
      match.status = "live";
    }

    const state = await this.loadOrRecoverState(
      match.matchId,
      match.cycle,
      match.currentInnings,
      match.score.battingTeam,
      match.score.bowlingTeam,
      match.score.legalBalls
    );

    const outcome = generateDeliveryOutcome();
    const currentOver = Math.floor(match.score.legalBalls / 6) + 1;
    const legalBallsAfter = match.score.legalBalls + (outcome.isLegal ? 1 : 0);
    const ballInOver = outcome.isLegal
      ? ((match.score.legalBalls % 6) + 1)
      : (match.score.legalBalls % 6);

    const runsTotal = outcome.runsBat + outcome.runsExtra;
    const newRuns = match.score.runs + runsTotal;
    const newWickets = match.score.wickets + (outcome.isWicket ? 1 : 0);
    const newOvers = formatOvers(legalBallsAfter);
    const newRunRate = calculateRunRate(newRuns, legalBallsAfter);
    const dismissedPlayer = outcome.isWicket ? state.striker : null;

    const seq = match.lastSeq + 1;
    const commentary = buildFallbackCommentary({
      over: currentOver,
      ballInOver: ballInOver || 1,
      batter: state.striker,
      bowler: state.bowler,
      outcome,
      dismissedPlayer,
    });

    let ballDoc: IBall;
    try {
      ballDoc = await Ball.create({
        matchId: match.matchId,
        cycle: match.cycle,
        seq,
        innings: match.currentInnings,
        over: currentOver,
        ballInOver,
        legalBallsAfter,
        isLegal: outcome.isLegal,
        extrasType: outcome.extrasType,
        runsBat: outcome.runsBat,
        runsExtra: outcome.runsExtra,
        runsTotal,
        isWicket: outcome.isWicket,
        wicketType: outcome.wicketType,
        batter: state.striker,
        nonStriker: state.nonStriker,
        bowler: state.bowler,
        dismissedPlayer,
        scoreAfter: {
          runs: newRuns,
          wickets: newWickets,
          legalBalls: legalBallsAfter,
          overs: newOvers,
          runRate: newRunRate,
        },
        commentary,
        aiCommentary: null,
        eventTimestamp: new Date(),
      });
    } catch (err) {
      const mongoErr = err as { code?: number };
      if (mongoErr && mongoErr.code === 11000) {
        // Self-heal if Match.lastSeq drifted behind the latest persisted Ball after a crash
        const latestBall = await Ball.findOne({ matchId: match.matchId })
          .sort({ seq: -1 })
          .lean();
        if (latestBall && latestBall.seq >= match.lastSeq) {
          match.lastSeq = latestBall.seq;
          if (
            latestBall.cycle === match.cycle &&
            latestBall.innings === match.currentInnings
          ) {
            match.score = {
              ...match.score,
              runs: latestBall.scoreAfter.runs,
              wickets: latestBall.scoreAfter.wickets,
              legalBalls: latestBall.scoreAfter.legalBalls,
              overs: latestBall.scoreAfter.overs,
              runRate: latestBall.scoreAfter.runRate,
              currentOver: Math.floor(latestBall.scoreAfter.legalBalls / 6) + 1,
              ballInOver: latestBall.scoreAfter.legalBalls % 6,
            };
          }
          await match.save();
          this.states.delete(match.matchId);
          console.warn(
            `Recovered '${match.matchId}' lastSeq drift -> ${latestBall.seq}. Resuming simulation.`
          );
          return this.stepMatch(match.matchId);
        }
      }
      throw err;
    }

    // Update strike / wicket state in memory
    if (outcome.isWicket && dismissedPlayer) {
      state.dismissed.add(dismissedPlayer);
      const batterList = TEAMS[state.battingTeam].batters;
      if (state.nextBatterIdx < batterList.length) {
        state.striker = batterList[state.nextBatterIdx++];
      }
    }

    const runsSwappingEnds =
      outcome.runsBat +
      (outcome.extrasType === "bye" || outcome.extrasType === "legbye"
        ? outcome.runsExtra
        : 0);
    if (runsSwappingEnds % 2 === 1) {
      [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
    }

    const overCompleted = outcome.isLegal && legalBallsAfter % 6 === 0;
    const maxLegalBalls = match.oversLimit * 6;
    const targetChased =
      match.currentInnings === 2 &&
      match.score.target !== null &&
      newRuns >= match.score.target;
    const inningsEnded =
      newWickets >= 10 || legalBallsAfter >= maxLegalBalls || targetChased;

    match.lastSeq = seq;
    match.score = {
      ...match.score,
      runs: newRuns,
      wickets: newWickets,
      legalBalls: legalBallsAfter,
      overs: newOvers,
      runRate: newRunRate,
      currentOver: inningsEnded
        ? currentOver
        : Math.floor(legalBallsAfter / 6) + 1,
      ballInOver: overCompleted ? 0 : legalBallsAfter % 6,
    };

    const completedInningsInfo = inningsEnded
      ? {
          matchId: match.matchId,
          cycle: match.cycle,
          innings: match.currentInnings,
          battingTeam: match.score.battingTeam,
          runs: newRuns,
          wickets: newWickets,
          overs: newOvers,
        }
      : null;

    if (overCompleted && !inningsEnded) {
      [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
      state.lastBowler = state.bowler;
      state.bowler = pickNextBowler(state.bowlingTeam, state.lastBowler);
      state.currentOverIdx += 1;
    }

    if (inningsEnded) {
      if (match.currentInnings === 1) {
        const target = newRuns + 1;
        match.currentInnings = 2;
        match.score = {
          battingTeam: "away",
          bowlingTeam: "home",
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          overs: "0.0",
          runRate: 0,
          target,
          currentOver: 1,
          ballInOver: 0,
        };
        this.states.delete(match.matchId);
      } else {
        match.status = "completed";
        const target = match.score.target ?? newRuns + 1;
        const firstRuns = target - 1;
        if (newRuns >= target) {
          const wicketsLeft = 10 - newWickets;
          match.resultText = `${TEAMS.away.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`;
        } else if (newRuns === firstRuns) {
          match.resultText = "Match tied!";
        } else {
          const margin = firstRuns - newRuns;
          match.resultText = `${TEAMS.home.name} won by ${margin} run${margin === 1 ? "" : "s"}`;
        }
        this.states.delete(match.matchId);
      }
    }

    await match.save();

    // Broadcast ball immediately BEFORE any AI/async work so live feed is never blocked!
    const serialized = serializeBallEvent(ballDoc);
    wsHub.broadcast(match.matchId, serialized);

    wsHub.broadcast(match.matchId, {
      type: "score_update",
      matchId: match.matchId,
      cycle: match.cycle,
      currentInnings: match.currentInnings,
      score: match.score,
      status: match.status,
      resultText: match.resultText,
    });

    // Fire non-blocking hooks after fan-out
    if (this.hooks.onBallPersisted) {
      this.hooks.onBallPersisted(ballDoc);
    }

    if ((overCompleted || inningsEnded) && this.hooks.onOverCompleted) {
      void this.hooks
        .onOverCompleted({
          matchId: match.matchId,
          cycle: match.cycle,
          innings: ballDoc.innings,
          completedOver: currentOver,
        })
        .catch((err) => console.error("Over completion hook error:", err));
    }

    if (completedInningsInfo && this.hooks.onInningsCompleted) {
      void this.hooks
        .onInningsCompleted(completedInningsInfo)
        .catch((err) => console.error("Innings completion hook error:", err));
    }

    return serialized;
  }
}

export const matchSimulator = new MatchSimulator();
