import { Types } from "mongoose";
import { ChatMessage } from "../models/ChatMessage.js";
import { UserRole } from "../models/User.js";
import { AppError } from "../utils/errors.js";
import { wsHub } from "../websocket/wsHub.js";
import { moderateChatMessage } from "./ai.service.js";
import { getMatchOrThrow, normalizeMatchId } from "./match.service.js";
import { checkChatRateLimit } from "./rateLimit.service.js";

export const postChatMessage = async (params: {
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
}) => {
  const match = await getMatchOrThrow(params.matchId);

  // 1. Enforce rate limit: 5 messages per 10 seconds per user per match
  const limit = checkChatRateLimit(params.userId, match.matchId);
  if (!limit.allowed) {
    throw new AppError(
      429,
      `Rate limit exceeded. Maximum 5 messages per 10 seconds. Try again in ${limit.retryAfterSeconds}s.`,
      { retryAfterSeconds: limit.retryAfterSeconds }
    );
  }

  // 2. AI + deterministic moderation (blocks abuse with HTTP 422)
  const moderation = await moderateChatMessage(params.text);
  if (!moderation.allowed) {
    throw new AppError(
      422,
      moderation.reason || "Message rejected by moderation."
    );
  }

  const created = await ChatMessage.create({
    matchId: match.matchId,
    userId: new Types.ObjectId(params.userId),
    userName: params.userName,
    userRole: params.userRole,
    text: params.text.trim(),
  });

  const payload = {
    id: created._id.toString(),
    matchId: created.matchId,
    userId: created.userId.toString(),
    userName: created.userName,
    userRole: created.userRole,
    text: created.text,
    createdAt: created.createdAt,
  };

  wsHub.broadcast(match.matchId, {
    type: "chat",
    matchId: match.matchId,
    message: payload,
  });

  return payload;
};

export const getRecentChatMessages = async (
  matchId: string,
  limit = 50
) => {
  const normalized = normalizeMatchId(matchId);
  await getMatchOrThrow(normalized);

  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 100);
  const docs = await ChatMessage.find({ matchId: normalized })
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();

  return docs.reverse().map((doc) => ({
    id: doc._id.toString(),
    matchId: doc.matchId,
    userId: doc.userId.toString(),
    userName: doc.userName,
    userRole: doc.userRole,
    text: doc.text,
    createdAt: doc.createdAt,
  }));
};
