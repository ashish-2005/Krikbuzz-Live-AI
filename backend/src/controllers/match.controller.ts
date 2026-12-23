import { NextFunction, Request, Response } from "express";
import { IBall } from "../models/Ball.js";
import {
  computeMatchStats,
  getBallsSince,
  getMatchOrThrow,
  listMatches,
  serializeBallEvent,
} from "../services/match.service.js";
import { matchSimulator } from "../simulator/matchSimulator.js";

const getRouteParam = (value: string | string[] | undefined): string => {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
};

export const getMatches = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const matches = await listMatches();
    res.status(200).json({ matches });
  } catch (err) {
    next(err);
  }
};

export const getMatch = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const matchId = getRouteParam(req.params.id);
    const [match, stats] = await Promise.all([
      getMatchOrThrow(matchId),
      computeMatchStats(matchId),
    ]);

    res.status(200).json({
      match: {
        ...match.toObject(),
        stats,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const getMatchBalls = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const matchId = getRouteParam(req.params.id);
    const sinceRaw = req.query.since;
    const limitRaw = req.query.limit;

    const since =
      typeof sinceRaw === "string" && sinceRaw.trim() !== ""
        ? Number(sinceRaw)
        : 0;
    const limit =
      typeof limitRaw === "string" && limitRaw.trim() !== ""
        ? Number(limitRaw)
        : 200;

    const balls = (await getBallsSince(matchId, since, limit)) as unknown as IBall[];

    res.status(200).json({
      balls: balls.map(serializeBallEvent),
    });
  } catch (err) {
    next(err);
  }
};

export const simulateBall = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const matchId = getRouteParam(req.params.id);
    const ball = await matchSimulator.simulateNextBall(matchId);

    res.status(201).json({
      ball,
    });
  } catch (err) {
    next(err);
  }
};
