import http from "http";
import { WebSocket, WebSocketServer } from "ws";
import { IBall } from "../models/Ball.js";
import {
  getBallsSince,
  normalizeMatchId,
  serializeBallEvent,
} from "../services/match.service.js";

export interface WsEvent {
  type: string;
  matchId?: string;
  seq?: number;
  [key: string]: unknown;
}

interface ClientMeta {
  ws: WebSocket;
  matchId: string;
  isAlive: boolean;
  replaying: boolean;
  buffer: WsEvent[];
  lastSentSeq: number;
}

class MatchWebSocketHub {
  private wss: WebSocketServer | null = null;
  private rooms = new Map<string, Set<ClientMeta>>();
  private pending = new Map<string, Set<ClientMeta>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  public attach(server: http.Server): void {
    if (this.wss) {
      return;
    }

    this.wss = new WebSocketServer({ server, path: "/ws" });

    this.wss.on("connection", (ws, req) => {
      void this.handleConnection(ws, req);
    });

    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeat();
    }, 30_000);

    console.log("WebSocket hub attached at path /ws");
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (!this.wss) {
      return;
    }

    for (const group of [this.rooms, this.pending]) {
      for (const clients of group.values()) {
        for (const client of clients) {
          client.ws.terminate();
        }
      }
      group.clear();
    }

    await new Promise<void>((resolve) => {
      this.wss?.close(() => resolve());
    });
    this.wss = null;
    console.log("WebSocket hub closed.");
  }

  public getConnectedCount(matchId?: string): number {
    if (matchId) {
      const normalized = normalizeMatchId(matchId);
      return (
        (this.rooms.get(normalized)?.size ?? 0) +
        (this.pending.get(normalized)?.size ?? 0)
      );
    }

    let total = 0;
    for (const set of this.rooms.values()) total += set.size;
    for (const set of this.pending.values()) total += set.size;
    return total;
  }

  /**
   * Broadcasts an event to every client subscribed to a match.
   * Serializes JSON once per event for fast sub-second fan-out.
   * Clients still replaying missed balls receive the event in their buffer
   * so they never lose a ball or see duplicates during handoff.
   */
  public broadcast(matchId: string, event: WsEvent): void {
    const normalized = normalizeMatchId(matchId);
    const payload = JSON.stringify(event);

    const activeClients = this.rooms.get(normalized);
    if (activeClients) {
      for (const client of activeClients) {
        if (client.ws.readyState === WebSocket.OPEN) {
          if (typeof event.seq === "number") {
            if (event.type === "ball" && event.seq <= client.lastSentSeq) {
              continue;
            }
            if (event.type === "ball") {
              client.lastSentSeq = event.seq;
            }
          }
          client.ws.send(payload);
        }
      }
    }

    const pendingClients = this.pending.get(normalized);
    if (pendingClients) {
      for (const client of pendingClients) {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.buffer.push(event);
        }
      }
    }
  }

  private async handleConnection(
    ws: WebSocket,
    req: http.IncomingMessage
  ): Promise<void> {
    const url = new URL(req.url ?? "/ws", "http://localhost");
    const rawMatchId = url.searchParams.get("matchId") ?? "demo";
    const matchId = normalizeMatchId(rawMatchId);

    const sinceRaw = url.searchParams.get("since");
    const hasSince = sinceRaw !== null && sinceRaw.trim() !== "";
    const sinceSeq = hasSince ? Number(sinceRaw) : NaN;
    const validSince =
      hasSince && Number.isFinite(sinceSeq) && sinceSeq >= 0
        ? Math.floor(sinceSeq)
        : null;

    const client: ClientMeta = {
      ws,
      matchId,
      isAlive: true,
      replaying: true,
      buffer: [],
      lastSentSeq: validSince ?? 0,
    };

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("close", () => {
      this.removeClient(client);
    });

    ws.on("error", () => {
      this.removeClient(client);
    });

    // Step 1: Register in `pending` BEFORE awaiting DB replay so live balls are buffered.
    this.addToSet(this.pending, matchId, client);

    let replayedCount = 0;
    try {
      if (validSince !== null) {
        // Fetch missed balls in ascending seq order (loop if >1000 missed)
        let cursor = validSince;
        while (ws.readyState === WebSocket.OPEN) {
          const missed = (await getBallsSince(
            matchId,
            cursor,
            500
          )) as unknown as IBall[];

          if (missed.length === 0) break;

          for (const ball of missed) {
            if (ws.readyState !== WebSocket.OPEN) break;
            if (ball.seq <= client.lastSentSeq) continue;

            ws.send(JSON.stringify(serializeBallEvent(ball)));
            client.lastSentSeq = ball.seq;
            replayedCount += 1;
          }

          cursor = missed[missed.length - 1].seq;
          if (missed.length < 500) break;
        }
      }

      if (ws.readyState !== WebSocket.OPEN) {
        this.removeClient(client);
        return;
      }

      // Step 2: Flush any live events buffered during replay, dropping duplicate ball seqs.
      const buffered = client.buffer;
      client.buffer = [];
      for (const event of buffered) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (event.type === "ball" && typeof event.seq === "number") {
          if (event.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = event.seq;
        }
        ws.send(JSON.stringify(event));
      }

      // Step 3: Promote client from pending -> active room atomically (sync JS turn).
      client.replaying = false;
      this.pending.get(matchId)?.delete(client);
      if (this.pending.get(matchId)?.size === 0) {
        this.pending.delete(matchId);
      }
      this.addToSet(this.rooms, matchId, client);

      ws.send(
        JSON.stringify({
          type: "connected",
          matchId,
          replayed: replayedCount,
          lastSeq: client.lastSentSeq,
        })
      );
    } catch (err) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "error",
            message:
              err instanceof Error
                ? err.message
                : "Failed to subscribe to match",
          })
        );
        ws.close(1011, "Subscription failed");
      }
      this.removeClient(client);
    }
  }

  private addToSet(
    map: Map<string, Set<ClientMeta>>,
    matchId: string,
    client: ClientMeta
  ): void {
    let set = map.get(matchId);
    if (!set) {
      set = new Set();
      map.set(matchId, set);
    }
    set.add(client);
  }

  private removeClient(client: ClientMeta): void {
    const pSet = this.pending.get(client.matchId);
    if (pSet) {
      pSet.delete(client);
      if (pSet.size === 0) this.pending.delete(client.matchId);
    }

    const rSet = this.rooms.get(client.matchId);
    if (rSet) {
      rSet.delete(client);
      if (rSet.size === 0) this.rooms.delete(client.matchId);
    }
  }

  private runHeartbeat(): void {
    for (const group of [this.rooms, this.pending]) {
      for (const clients of group.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            this.removeClient(client);
            client.ws.terminate();
            continue;
          }
          client.isAlive = false;
          if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.ping();
          }
        }
      }
    }
  }
}

export const wsHub = new MatchWebSocketHub();
