import mongoose, { Document, Schema } from "mongoose";

export type MatchFormat = "T20" | "ODI" | "TEST";
export type MatchStatus = "upcoming" | "live" | "completed";
export type TeamSide = "home" | "away";

export interface ITeamInfo {
  name: string;
  shortName: string;
  color: string;
}

export interface IScoreSnapshot {
  battingTeam: TeamSide;
  bowlingTeam: TeamSide;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  currentOver: number;
  ballInOver: number;
}

export interface IInningsSummary {
  innings: 1 | 2;
  battingTeam: TeamSide;
  runs: number;
  wickets: number;
  overs: string;
  summary: string;
  highlights: string[];
  generatedAt: Date;
}

export interface IMatch extends Document {
  matchId: string;
  title: string;
  venue: string;
  format: MatchFormat;
  oversLimit: number;
  teams: {
    home: ITeamInfo;
    away: ITeamInfo;
  };
  status: MatchStatus;
  cycle: number;
  currentInnings: 1 | 2;
  lastSeq: number;
  score: IScoreSnapshot;
  inningsSummaries: IInningsSummary[];
  resultText: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const teamInfoSchema = new Schema<ITeamInfo>(
  {
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true, maxlength: 5 },
    color: { type: String, required: true, default: "#2563eb" },
  },
  { _id: false }
);

const scoreSnapshotSchema = new Schema<IScoreSnapshot>(
  {
    battingTeam: { type: String, enum: ["home", "away"], required: true },
    bowlingTeam: { type: String, enum: ["home", "away"], required: true },
    runs: { type: Number, required: true, default: 0, min: 0 },
    wickets: { type: Number, required: true, default: 0, min: 0, max: 10 },
    legalBalls: { type: Number, required: true, default: 0, min: 0 },
    overs: { type: String, required: true, default: "0.0" },
    runRate: { type: Number, required: true, default: 0, min: 0 },
    target: { type: Number, default: null },
    currentOver: { type: Number, required: true, default: 1, min: 1 },
    ballInOver: { type: Number, required: true, default: 0, min: 0, max: 6 },
  },
  { _id: false }
);

const inningsSummarySchema = new Schema<IInningsSummary>(
  {
    innings: { type: Number, enum: [1, 2], required: true },
    battingTeam: { type: String, enum: ["home", "away"], required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    overs: { type: String, required: true },
    summary: { type: String, required: true },
    highlights: { type: [String], default: [] },
    generatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const matchSchema = new Schema<IMatch>(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    title: { type: String, required: true, trim: true },
    venue: { type: String, default: "Wankhede Stadium, Mumbai", trim: true },
    format: { type: String, enum: ["T20", "ODI", "TEST"], default: "T20" },
    oversLimit: { type: Number, required: true, default: 20, min: 1 },
    teams: {
      home: { type: teamInfoSchema, required: true },
      away: { type: teamInfoSchema, required: true },
    },
    status: {
      type: String,
      enum: ["upcoming", "live", "completed"],
      default: "live",
      index: true,
    },
    cycle: { type: Number, required: true, default: 1, min: 1 },
    currentInnings: { type: Number, enum: [1, 2], default: 1 },
    lastSeq: { type: Number, required: true, default: 0, min: 0 },
    score: { type: scoreSnapshotSchema, required: true },
    inningsSummaries: { type: [inningsSummarySchema], default: [] },
    resultText: { type: String, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const Match = mongoose.model<IMatch>("Match", matchSchema);
