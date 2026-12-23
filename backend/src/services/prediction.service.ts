import { Types } from "mongoose";
import { Ball } from "../models/Ball.js";
import { Prediction, PredictionBucket } from "../models/Prediction.js";
import { AppError } from "../utils/errors.js";
import { getRunsBucket, scorePrediction } from "../utils/cricket.js";
import { wsHub } from "../websocket/wsHub.js";
import { getMatchOrThrow, normalizeMatchId } from "./match.service.js";

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  adjacentHits: number;
  totalPredictions: number;
}

export const submitPrediction = async (params: {
  matchId: string;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
}) => {
  const match = await getMatchOrThrow(params.matchId);

  if (match.status === "completed") {
    throw new AppError(409, "Match is completed; predictions are closed.");
  }

  if (params.over > match.oversLimit) {
    throw new AppError(
      400,
      `Over must be between 1 and ${match.oversLimit}.`
    );
  }

  // Lock rule: cannot predict an innings that has already ended
  if (params.innings < match.currentInnings) {
    throw new AppError(
      409,
      `Innings ${params.innings} has already ended; predictions are locked.`
    );
  }

  // Lock rule: once ANY delivery (including wide/no-ball) has occurred in the over, it is locked
  const overStarted = await Ball.exists({
    matchId: match.matchId,
    cycle: match.cycle,
    innings: params.innings,
    over: params.over,
  });

  if (overStarted) {
    throw new AppError(
      409,
      `Over ${params.over} of innings ${params.innings} has already started and is locked.`
    );
  }

  // Unique index { matchId, cycle, userId, innings, over } enforces 1 prediction per fan per over
  try {
    const prediction = await Prediction.create({
      matchId: match.matchId,
      cycle: match.cycle,
      userId: new Types.ObjectId(params.userId),
      userName: params.userName,
      innings: params.innings,
      over: params.over,
      bucket: params.bucket,
      status: "pending",
    });

    return prediction.toObject();
  } catch (err) {
    const mongoErr = err as { code?: number };
    if (mongoErr && mongoErr.code === 11000) {
      throw new AppError(
        409,
        `You have already submitted a prediction for innings ${params.innings}, over ${params.over}.`
      );
    }
    throw err;
  }
};

export const getLeaderboard = async (
  matchId: string
): Promise<LeaderboardEntry[]> => {
  const normalized = normalizeMatchId(matchId);
  const match = await getMatchOrThrow(normalized);

  const rows = await Prediction.aggregate<{
    _id: Types.ObjectId;
    name: string;
    points: number;
    exactHits: number;
    adjacentHits: number;
    totalPredictions: number;
  }>([
    {
      $match: {
        matchId: match.matchId,
        cycle: match.cycle,
      },
    },
    {
      $group: {
        _id: "$userId",
        name: { $first: "$userName" },
        points: { $sum: "$pointsAwarded" },
        exactHits: {
          $sum: { $cond: [{ $eq: ["$pointsAwarded", 10] }, 1, 0] },
        },
        adjacentHits: {
          $sum: { $cond: [{ $eq: ["$pointsAwarded", 3] }, 1, 0] },
        },
        totalPredictions: { $sum: 1 },
      },
    },
    {
      $sort: {
        points: -1,
        exactHits: -1,
        name: 1,
      },
    },
    {
      $limit: 50,
    },
  ]);

  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row._id.toString(),
    name: row.name,
    points: row.points,
    exactHits: row.exactHits,
    adjacentHits: row.adjacentHits,
    totalPredictions: row.totalPredictions,
  }));
};

export const getUserPredictions = async (matchId: string, userId: string) => {
  const match = await getMatchOrThrow(matchId);
  return Prediction.find({
    matchId: match.matchId,
    cycle: match.cycle,
    userId: new Types.ObjectId(userId),
  })
    .sort({ innings: -1, over: -1 })
    .lean();
};

export const scoreCompletedOver = async (params: {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  completedOver: number;
}): Promise<number> => {
  const pendingPredictions = await Prediction.find({
    matchId: params.matchId,
    cycle: params.cycle,
    innings: params.innings,
    over: params.completedOver,
    status: "pending",
  });

  if (pendingPredictions.length === 0) {
    return 0;
  }

  const runAgg = await Ball.aggregate<{ totalRuns: number }>([
    {
      $match: {
        matchId: params.matchId,
        cycle: params.cycle,
        innings: params.innings,
        over: params.completedOver,
      },
    },
    {
      $group: {
        _id: null,
        totalRuns: { $sum: "$runsTotal" },
      },
    },
  ]);

  const actualRuns = runAgg[0]?.totalRuns ?? 0;
  const actualBucket = getRunsBucket(actualRuns);

  const ops = pendingPredictions.map((pred) => ({
    updateOne: {
      filter: { _id: pred._id, status: "pending" as const },
      update: {
        $set: {
          status: "scored" as const,
          actualRuns,
          actualBucket,
          pointsAwarded: scorePrediction(pred.bucket, actualBucket),
        },
      },
    },
  }));

  await Prediction.bulkWrite(ops);

  const leaderboard = await getLeaderboard(params.matchId);
  wsHub.broadcast(params.matchId, {
    type: "leaderboard",
    matchId: params.matchId,
    innings: params.innings,
    completedOver: params.completedOver,
    actualRuns,
    actualBucket,
    leaderboard,
  });

  return pendingPredictions.length;
};
