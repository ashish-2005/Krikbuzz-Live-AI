import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  getRecentChatMessages,
  postChatMessage,
} from "../services/chat.service.js";
import { AppError } from "../utils/errors.js";

const chatSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Message text is required")
    .max(500, "Message must be 500 characters or fewer"),
});

const getRouteParam = (value: string | string[] | undefined): string => {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
};

export const sendChat = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError(401, "Authentication required");
    }

    const matchId = getRouteParam(req.params.id);
    const { text } = chatSchema.parse(req.body);

    const message = await postChatMessage({
      matchId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
    });

    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
};

export const getChat = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const matchId = getRouteParam(req.params.id);
    const limitRaw = req.query.limit;
    const limit =
      typeof limitRaw === "string" && limitRaw.trim() !== ""
        ? Number(limitRaw)
        : 50;

    const messages = await getRecentChatMessages(matchId, limit);
    res.status(200).json({ messages });
  } catch (err) {
    next(err);
  }
};
