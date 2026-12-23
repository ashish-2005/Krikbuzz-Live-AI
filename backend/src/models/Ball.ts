import mongoose, { Document, Schema } from "mongoose";

export type ExtrasType = "none" | "wide" | "noball" | "bye" | "legbye";
export type WicketType = "bowled" | "caught" | "lbw" | "run_out" | "stumped";

export interface IBallScoreAfter {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

export interface IBall extends Document {
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  legalBallsAfter: number;
  isLegal: boolean;
  extrasType: ExtrasType;
  runsBat: number;
  runsExtra: number;
  runsTotal: number;
  isWicket: boolean;
  wicketType: WicketType | null;
  batter: string;
  nonStriker: string;
  bowler: string;
  dismissedPlayer: string | null;
  scoreAfter: IBallScoreAfter;
  commentary: string;
  aiCommentary: string | null;
  eventTimestamp: Date;
}

const ballScoreAfterSchema = new Schema<IBallScoreAfter>(
  {
    runs: { type: Number, required: true, min: 0 },
    wickets: { type: Number, required: true, min: 0, max: 10 },
    legalBalls: { type: Number, required: true, min: 0 },
    overs: { type: String, required: true },
    runRate: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const ballSchema = new Schema<IBall>(
  {
    matchId: { type: String, required: true, lowercase: true, trim: true },
    cycle: { type: Number, required: true, default: 1, min: 1 },
    seq: { type: Number, required: true, min: 1 },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true, min: 1 },
    ballInOver: { type: Number, required: true, min: 0, max: 6 },
    legalBallsAfter: { type: Number, required: true, min: 0 },
    isLegal: { type: Boolean, required: true },
    extrasType: {
      type: String,
      enum: ["none", "wide", "noball", "bye", "legbye"],
      default: "none",
    },
    runsBat: { type: Number, required: true, min: 0, max: 6 },
    runsExtra: { type: Number, required: true, min: 0 },
    runsTotal: { type: Number, required: true, min: 0 },
    isWicket: { type: Boolean, required: true, default: false },
    wicketType: {
      type: String,
      enum: ["bowled", "caught", "lbw", "run_out", "stumped", null],
      default: null,
    },
    batter: { type: String, required: true, trim: true },
    nonStriker: { type: String, required: true, trim: true },
    bowler: { type: String, required: true, trim: true },
    dismissedPlayer: { type: String, default: null },
    scoreAfter: { type: ballScoreAfterSchema, required: true },
    commentary: { type: String, required: true, default: "" },
    aiCommentary: { type: String, default: null },
    eventTimestamp: { type: Date, required: true, default: Date.now },
  },
  {
    versionKey: false,
  }
);

// Guarantees strictly unique, ordered sequence numbers per match
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

// Fast lookup for over-level aggregations (predictions scoring & Ask the match)
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });

export const Ball = mongoose.model<IBall>("Ball", ballSchema);
