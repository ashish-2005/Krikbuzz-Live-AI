import { PredictionBucket } from "../models/Prediction.js";

/**
 * Formats legal balls count into standard cricket overs notation (e.g. 14 -> "2.2").
 * Wides and no-balls do NOT increment legalBalls.
 */
export const formatOvers = (legalBalls: number): string => {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInCurrentOver = safeBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
};

/**
 * Computes run rate rounded to 2 decimal places.
 * Uses legalBalls / 6 as overs; returns 0 if no legal ball has been bowled.
 */
export const calculateRunRate = (runs: number, legalBalls: number): number => {
  if (legalBalls <= 0) {
    return 0;
  }
  const overs = legalBalls / 6;
  return Number((runs / overs).toFixed(2));
};

/**
 * Maps total runs scored in an over to its prediction bucket.
 */
export const getRunsBucket = (runsInOver: number): PredictionBucket => {
  if (runsInOver <= 5) return "0-5";
  if (runsInOver <= 10) return "6-10";
  return "11+";
};

const BUCKET_ORDER: readonly PredictionBucket[] = ["0-5", "6-10", "11+"];

/**
 * Scores a fan's prediction against the actual bucket for an over:
 * - Exact bucket match: 10 points
 * - Adjacent (next) bucket: 3 points
 * - Otherwise: 0 points
 */
export const scorePrediction = (
  predicted: PredictionBucket,
  actual: PredictionBucket
): number => {
  const predictedIdx = BUCKET_ORDER.indexOf(predicted);
  const actualIdx = BUCKET_ORDER.indexOf(actual);
  const diff = Math.abs(predictedIdx - actualIdx);

  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
};
