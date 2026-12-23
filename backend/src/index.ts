
import "dotenv/config";
import http from "http";
import app from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { ensureAdminUser, ensureDemoMatch } from "./config/seed.js";
import {
  generateAndSaveInningsSummary,
  generateBallCommentaryAsync,
} from "./services/ai.service.js";
import { scoreCompletedOver } from "./services/prediction.service.js";
import { matchSimulator } from "./simulator/matchSimulator.js";
import { wsHub } from "./websocket/wsHub.js";

const startServer = async (): Promise<void> => {
  if (!env.JWT_SECRET) {
    console.warn(
      "WARNING: JWT_SECRET is not set. /api/auth/signup and /api/auth/login will return 500 until configured in backend/.env."
    );
  }

  await connectDatabase();
  await ensureDemoMatch();
  await ensureAdminUser();

  const server = http.createServer(app);
  wsHub.attach(server);

  matchSimulator.setHooks({
    onBallPersisted: (ball) => {
      generateBallCommentaryAsync(ball);
    },
    onOverCompleted: async (params) => {
      await scoreCompletedOver(params);
    },
    onInningsCompleted: async (params) => {
      await generateAndSaveInningsSummary(params);
    },
  });

  server.listen(env.PORT, () => {
    console.log("===================================");
    console.log("       KRIKBUZZ LIVE AI");
    console.log("===================================");
    console.log(`Server running: http://localhost:${env.PORT}`);
    console.log(`Health API: http://localhost:${env.PORT}/api/health`);
    console.log(`WebSocket: ws://localhost:${env.PORT}/ws?matchId=demo&since=0`);
    console.log(`Environment: ${env.NODE_ENV}`);
    console.log("===================================");

    matchSimulator.startDemoLoop();
  });

  // Graceful shutdown
  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n${signal} received. Shutting down server...`);

    matchSimulator.stopAll();

    server.close(async () => {
      console.log("HTTP server closed successfully.");
      await wsHub.close();
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
};

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
