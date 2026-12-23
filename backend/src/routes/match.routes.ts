import { Router } from "express";
import { askMatch } from "../controllers/ask.controller.js";
import { getChat, sendChat } from "../controllers/chat.controller.js";
import {
  getMatch,
  getMatchBalls,
  getMatches,
  simulateBall,
} from "../controllers/match.controller.js";
import {
  createPrediction,
  getMatchLeaderboard,
  getMyPredictions,
} from "../controllers/prediction.controller.js";
import {
  optionalAuth,
  requireAuth,
  requireRole,
} from "../middleware/auth.middleware.js";

const router = Router();

router.get("/", getMatches);
router.get("/:id", getMatch);
router.get("/:id/balls", getMatchBalls);

router.post("/:id/predictions", requireAuth, createPrediction);
router.get("/:id/predictions", requireAuth, getMyPredictions);
router.get("/:id/leaderboard", getMatchLeaderboard);

router.get("/:id/chat", getChat);
router.post("/:id/chat", requireAuth, sendChat);

router.post("/:id/ask", optionalAuth, askMatch);

router.post("/:id/simulate", requireAuth, requireRole("admin"), simulateBall);

export default router;
