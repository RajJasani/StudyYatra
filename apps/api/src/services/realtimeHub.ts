import { createAdapter } from "@socket.io/redis-adapter";
import type { BattleScoreboardView, LeaderboardScope, LeaderboardWindow } from "@studyyatra/shared";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { SESSION_COOKIE_NAME } from "../plugins/authGuard.js";
import type { AuthService } from "./authService.js";
import type { LeaderboardService } from "./leaderboardService.js";
import type { SessionStore } from "./sessionStore.js";

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq > 0 && trimmed.slice(0, eq) === name) {
      return decodeURIComponent(trimmed.slice(eq + 1));
    }
  }
  return null;
}

export interface RoomBroadcastPayload {
  room: string;
  emittedAt: string;
  periodKey: string;
  entries: unknown[];
}

export class RealtimeHub {
  public readonly io: SocketIOServer;
  private readonly dirtyRooms = new Set<string>();
  private readonly dirtyBattles = new Set<string>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private battleFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private battleScoreboardProvider?: (battleId: string) => Promise<BattleScoreboardView | null>;
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;
  public totalFlushes = 0;
  public totalBroadcasts = 0;
  public totalBattleBroadcasts = 0;

  constructor(
    app: FastifyInstance,
    private readonly params: {
      allowedOrigins: string[];
      sessions: SessionStore;
      authService: AuthService;
      leaderboardService: LeaderboardService;
      redisClient?: Redis;
      throttleMs?: number;
      logger?: FastifyBaseLogger;
    },
  ) {
    this.io = new SocketIOServer(app.server, {
      path: "/socket.io/",
      cors: {
        origin: params.allowedOrigins,
        credentials: true,
      },
      transports: ["websocket", "polling"],
    });

    if (params.redisClient) {
      this.pubClient = params.redisClient.duplicate();
      this.subClient = params.redisClient.duplicate();
      this.io.adapter(createAdapter(this.pubClient, this.subClient));
    }

    this.io.use((socket, next) => {
      void this.authenticateSocket(socket, next);
    });

    this.io.on("connection", (socket) => {
      this.registerSocketHandlers(socket);
    });
  }

  private async authenticateSocket(socket: Socket, next: (err?: Error) => void): Promise<void> {
    try {
      const sessionId = parseCookieValue(socket.handshake.headers.cookie, SESSION_COOKIE_NAME);
      if (!sessionId) {
        next(new Error("Unauthorized: missing session cookie"));
        return;
      }
      const session = await this.params.sessions.getSession(sessionId);
      if (!session) {
        next(new Error("Unauthorized: invalid session"));
        return;
      }
      const user = await this.params.authService.loadAuthUser(session.userId);
      if (!user) {
        next(new Error("Unauthorized: user unavailable"));
        return;
      }
      socket.data.user = user;
      next();
    } catch (error: unknown) {
      next(error instanceof Error ? error : new Error("Unauthorized"));
    }
  }

  private registerSocketHandlers(socket: Socket): void {
    socket.on(
      "join:leaderboard",
      (payload: { scope?: LeaderboardScope; window?: LeaderboardWindow; leagueId?: string }) => {
        const user = socket.data.user as
          { campusId: string | null; sectionId: string | null } | undefined;
        if (!user) return;

        const scope = payload.scope ?? "league";
        const win = payload.window ?? "weekly";

        for (const room of socket.rooms) {
          if (room.startsWith("lb:")) {
            void socket.leave(room);
          }
        }

        let targetRoom: string | null = null;
        if (scope === "league" && payload.leagueId) {
          targetRoom = `lb:league:${payload.leagueId}`;
        } else if (scope === "all_campus" || scope === "most_improved") {
          targetRoom = `lb:${scope}:${win}`;
        } else if (scope === "campus" && user.campusId) {
          targetRoom = `lb:campus:${user.campusId}:${win}`;
        } else if (scope === "batch" && user.sectionId) {
          targetRoom = `lb:batch:${user.sectionId}:${win}`;
        }

        if (targetRoom) {
          void socket.join(targetRoom);
        }
      },
    );

    socket.on("join:battle", (payload: { battleId?: string }) => {
      if (!socket.data.user || !payload.battleId) return;
      for (const room of socket.rooms) {
        if (room.startsWith("battle:")) {
          void socket.leave(room);
        }
      }
      void socket.join(`battle:${payload.battleId}`);
    });
  }

  public setBattleScoreboardProvider(
    provider: (battleId: string) => Promise<BattleScoreboardView | null>,
  ): void {
    this.battleScoreboardProvider = provider;
  }

  public scheduleBattleBroadcast(battleId: string): void {
    this.dirtyBattles.add(battleId);
    if (this.battleFlushTimer) {
      return;
    }
    const waitMs = Math.min(this.params.throttleMs ?? 250, 500);
    this.battleFlushTimer = setTimeout(() => {
      this.battleFlushTimer = null;
      void this.flushBattleBroadcasts();
    }, waitMs);
  }

  public async flushBattleBroadcasts(): Promise<BattleScoreboardView[]> {
    if (this.dirtyBattles.size === 0 || !this.battleScoreboardProvider) {
      return [];
    }
    const ids = Array.from(this.dirtyBattles);
    this.dirtyBattles.clear();

    const emitted: BattleScoreboardView[] = [];
    for (const battleId of ids) {
      try {
        const board = await this.battleScoreboardProvider(battleId);
        if (!board) continue;
        this.io.to(`battle:${battleId}`).emit("battle:update", board);
        this.totalBattleBroadcasts += 1;
        emitted.push(board);
      } catch (error: unknown) {
        this.params.logger?.warn({ err: error, battleId }, "Battle Socket.IO broadcast failed");
      }
    }
    return emitted;
  }

  public emitBattleClosed(battleId: string, scoreboard: BattleScoreboardView): void {
    this.io.to(`battle:${battleId}`).emit("battle:closed", scoreboard);
    this.totalBattleBroadcasts += 1;
  }

  /**
   * Queues dirty leaderboard rooms and flushes coalesced updates at most once per throttle window (500ms default).
   * Shared Socket.IO broadcasts ALWAYS run in strict anonymous mode (viewerUserId = null, auditMode = false).
   */
  public scheduleLeaderboardBroadcast(rooms: readonly string[]): void {
    if (rooms.length === 0) return;
    for (const room of rooms) {
      this.dirtyRooms.add(room);
    }

    if (this.flushTimer) {
      return;
    }

    const waitMs = this.params.throttleMs ?? 500;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flushPendingBroadcasts();
    }, waitMs);
  }

  public async flushPendingBroadcasts(): Promise<RoomBroadcastPayload[]> {
    if (this.dirtyRooms.size === 0) {
      return [];
    }

    const snapshotRooms = Array.from(this.dirtyRooms);
    this.dirtyRooms.clear();
    this.totalFlushes += 1;

    const emitted: RoomBroadcastPayload[] = [];
    for (const room of snapshotRooms) {
      try {
        const payload = await this.buildAnonymizedRoomPayload(room);
        if (!payload) continue;
        this.io.to(room).emit("leaderboard:update", payload);
        this.totalBroadcasts += 1;
        emitted.push(payload);
      } catch (error: unknown) {
        this.params.logger?.warn({ err: error, room }, "Leaderboard Socket.IO broadcast failed");
      }
    }

    return emitted;
  }

  private async buildAnonymizedRoomPayload(room: string): Promise<RoomBroadcastPayload | null> {
    if (room.startsWith("lb:league:")) {
      const board = await this.params.leaderboardService.getLeaderboard({
        viewerUserId: null,
        scope: "league",
        window: "weekly",
        limit: 30,
        auditMode: false,
      });
      return {
        room,
        emittedAt: new Date().toISOString(),
        periodKey: board.periodKey,
        entries: board.entries,
      };
    }

    if (room.startsWith("lb:all_campus:") || room.startsWith("lb:most_improved:")) {
      const [, rawScope, rawWindow] = room.split(":");
      const scope = (rawScope ?? "all_campus") as LeaderboardScope;
      const win = (rawWindow ?? "weekly") as LeaderboardWindow;
      const board = await this.params.leaderboardService.getLeaderboard({
        viewerUserId: null,
        scope,
        window: win,
        limit: 50,
        auditMode: false,
      });
      return {
        room,
        emittedAt: new Date().toISOString(),
        periodKey: board.periodKey,
        entries: board.entries,
      };
    }

    return {
      room,
      emittedAt: new Date().toISOString(),
      periodKey: "",
      entries: [],
    };
  }

  public async close(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.battleFlushTimer) {
      clearTimeout(this.battleFlushTimer);
      this.battleFlushTimer = null;
    }
    await this.io.close();
    if (this.pubClient) {
      await this.pubClient.quit().catch(() => this.pubClient?.disconnect());
    }
    if (this.subClient) {
      await this.subClient.quit().catch(() => this.subClient?.disconnect());
    }
  }
}
