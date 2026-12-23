import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { answerMatchQuestion } from "../services/ai.service.js";

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Question must be at least 2 characters")
    .max(300, "Question must be 300 characters or fewer"),
});

const getRouteParam = (value: string | string[] | undefined): string => {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
};

export const askMatch = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const matchId = getRouteParam(req.params.id);
    const { question } = askSchema.parse(req.body);

    const result = await answerMatchQuestion(matchId, question);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};
