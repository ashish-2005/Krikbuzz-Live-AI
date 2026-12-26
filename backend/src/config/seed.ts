import bcrypt from "bcrypt";
import { env } from "./env.js";
import { Ball } from "../models/Ball.js";
import { Match } from "../models/Match.js";
import { User } from "../models/User.js";

export const DEMO_MATCH_ID = "demo";

export const ensureDemoMatch = async (): Promise<void> => {
  const existing = await Match.findOne({ matchId: DEMO_MATCH_ID });
  if (existing) {
    let dirty = false;
    if (existing.status !== "live") {
      existing.status = "live";
      dirty = true;
    }

    // Self-heal if a prior crash inserted a Ball right before Match.save() persisted lastSeq
    const latestBall = await Ball.findOne({ matchId: DEMO_MATCH_ID })
      .sort({ seq: -1 })
      .lean();
    if (latestBall && latestBall.seq > existing.lastSeq) {
      existing.lastSeq = latestBall.seq;
      if (latestBall.cycle === existing.cycle && latestBall.innings === existing.currentInnings) {
        existing.score = {
          ...existing.score,
          runs: latestBall.scoreAfter.runs,
          wickets: latestBall.scoreAfter.wickets,
          legalBalls: latestBall.scoreAfter.legalBalls,
          overs: latestBall.scoreAfter.overs,
          runRate: latestBall.scoreAfter.runRate,
          currentOver: Math.floor(latestBall.scoreAfter.legalBalls / 6) + 1,
          ballInOver: latestBall.scoreAfter.legalBalls % 6,
        };
      }
      dirty = true;
      console.warn(
        `Reconciled demo match lastSeq to ${latestBall.seq} from latest persisted ball.`
      );
    }

    if (dirty) {
      await existing.save();
    }
    return;
  }

  await Match.create({
    matchId: DEMO_MATCH_ID,
    title: "India vs Australia — Live Demo T20",
    venue: "Wankhede Stadium, Mumbai",
    format: "T20",
    oversLimit: 20,
    teams: {
      home: {
        name: "India",
        shortName: "IND",
        color: "#1d4ed8",
      },
      away: {
        name: "Australia",
        shortName: "AUS",
        color: "#d97706",
      },
    },
    status: "live",
    cycle: 1,
    currentInnings: 1,
    lastSeq: 0,
    score: {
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
    },
    inningsSummaries: [],
    resultText: null,
  });

  console.log("Seeded always-live demo match (matchId: demo).");
};

export const ensureAdminUser = async (): Promise<void> => {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    return;
  }

  const email = env.ADMIN_EMAIL.toLowerCase().trim();
  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== "admin") {
      existing.role = "admin";
      await existing.save();
      console.log(`Updated existing user to admin role: ${email}`);
    }
    return;
  }

  const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 10);
  await User.create({
    name: env.ADMIN_NAME,
    email,
    passwordHash,
    role: "admin",
  });

  console.log(`Seeded admin account: ${email}`);
};
