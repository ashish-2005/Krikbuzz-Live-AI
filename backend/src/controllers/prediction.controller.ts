import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  getLeaderboard,
  getUserPredictions,
  submitPrediction,
} from "../services/prediction.service.js";
import { AppError } from "../utils/errors.js";

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(["0-5", "6-10", "11+"]),
});

const getRouteParam = (value: string | string[] | undefined): string => {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
};

export const createPrediction = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required");
    }

    const matchId = getRouteParam(req.params.id);
    const { innings, over, bucket } = predictionSchema.parse(req.body);

    const prediction = await submitPrediction({
      matchId,
      userId: req.user.id,
      userName: req.user.name,
      innings,
      over,
      bucket,
    });

    res.status(201).json({ prediction });
  } catch (err) {
    next(err);
  }
};

export const getMyPredictions = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required");
    }

    const matchId = getRouteParam(req.params.id);
    const predictions = await getUserPredictions(matchId, req.user.id);

    res.status(200).json({ predictions });
  } catch (err) {
    next(err);
  }
};

export const getMatchLeaderboard = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const matchId = getRouteParam(req.params.id);
    const leaderboard = await getLeaderboard(matchId);

    res.status(200).json({ leaderboard });
  } catch (err) {
    next(err);
  }
};
