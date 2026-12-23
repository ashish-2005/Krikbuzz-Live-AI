import mongoose, { Document, Schema, Types } from "mongoose";

export type PredictionBucket = "0-5" | "6-10" | "11+";
export type PredictionStatus = "pending" | "scored";

export interface IPrediction extends Document {
  matchId: string;
  cycle: number;
  userId: Types.ObjectId;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  pointsAwarded: number;
  createdAt: Date;
  updatedAt: Date;
}

const predictionSchema = new Schema<IPrediction>(
  {
    matchId: { type: String, required: true, lowercase: true, trim: true },
    cycle: { type: Number, required: true, default: 1, min: 1 },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userName: { type: String, required: true, trim: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true, min: 1 },
    bucket: {
      type: String,
      enum: ["0-5", "6-10", "11+"],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "scored"],
      default: "pending",
    },
    actualRuns: { type: Number, default: null },
    actualBucket: {
      type: String,
      enum: ["0-5", "6-10", "11+", null],
      default: null,
    },
    pointsAwarded: { type: Number, required: true, default: 0 },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Enforces one prediction per fan per over (race-condition proof)
predictionSchema.index(
  { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);

// Fast lookup when scoring completed overs
predictionSchema.index({ matchId: 1, cycle: 1, status: 1, innings: 1, over: 1 });

export const Prediction = mongoose.model<IPrediction>(
  "Prediction",
  predictionSchema
);
