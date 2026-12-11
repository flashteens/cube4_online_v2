/**
 * Cube4 Online — High-Performance Atomic WebSocket Game Server
 * Single-threaded event-loop state machine with O(1) maps and zero thread contention.
 * Author: FlashTeens
 */
import type { WebSocket } from 'ws';
import {
  ClientMessageSchema,
  MAX_NICKNAME_LENGTH,
  MAX_ROOM_NAME_LENGTH,
  PROTOCOL_VERSION,
  isCleanText,
  sanitizeText,
  type ClientMessage,
  type ErrorCode,
  type HealthResponse,
  type RoomSummary,
  type ServerMessage,
  type SystemBroadcastItem,
} from '@cube4/shared';
import type { IBroadcastStore } from './broadcastStore.js';
import type { ServerConfig } from './config.js';
import { TokenBucketRateLimiter } from './rateLimiter.js';
import { GameRoom } from './room.js';

export type SessionPhase = 'LOBBY' | 'WAITING' | 'PLAYING' | 'POST_GAME';

const MAX_BUFFERED_BYTES = 262_144; // 256 KB slow-consumer guard

export interface ClientSession {
  readonly id: number;
  readonly ws: WebSocket;
  readonly rateLimiter: TokenBucketRateLimiter;
  nickname: string | null;
  phase: SessionPhase;
  room: GameRoom | null;
  lastPongMs: number;
}

export class Cube4GameServer {
  private nextPlayerId = 1;
  private readonly startTimeMs = Date.now();
  private readonly sessionsById = new Map<number, ClientSession>();
  private readonly roomsByName = new Map<string, GameRoom>();
  private readonly publicWaitingRooms = new Set<string>();

  constructor(
    private readonly config: ServerConfig,
    private readonly broadcastStore: IBroadcastStore,
  ) {}

  getConnectionCount(): number {
    return this.sessionsById.size;
  }

  getHealthSnapshot(): HealthResponse {
    let activeRooms = 0;
    let waitingRooms = 0;
    for (const room of this.roomsByName.values()) {
      if (room.engine.getPhase() === 'playing') activeRooms++;
      else if (room.engine.getPhase() === 'waiting') waitingRooms++;
    }
    return {
      status: 'ok',
      version: this.config.version,
      protocolVersion: PROTOCOL_VERSION,
      uptimeSeconds: Math.floor((Date.now() - this.startTimeMs) / 1000),
      onlinePlayers: this.sessionsById.size,
      activeRooms,
      waitingRooms,
    };
  }

  registerConnection(ws: WebSocket): ClientSession {
    const id = this.nextPlayerId++;
    const session: ClientSession = {
      id,
      ws,
      rateLimiter: new TokenBucketRateLimiter(20, 10, 3),
      nickname: null,
      phase: 'LOBBY',
      room: null,
      lastPongMs: Date.now(),
    };
    this.sessionsById.set(id, session);

    this.sendTo(session, {
      type: 'welcome',
      payload: {
        playerId: id,
        protocolVersion: PROTOCOL_VERSION,
        serverVersion: this.config.version,
        serverTimeMs: Date.now(),
        turnDurationMs: this.config.turnDurationMs,
        broadcasts: this.broadcastStore.getAll(),
      },
    });

    return session;
  }

  handlePong(session: ClientSession): void {
    session.lastPongMs = Date.now();
  }

  runHeartbeatSweep(nowMs = Date.now()): void {
    for (const session of this.sessionsById.values()) {
      if (nowMs - session.lastPongMs > this.config.heartbeatTimeoutMs) {
        session.ws.terminate();
        continue;
      }
      if (session.ws.readyState === session.ws.OPEN) {
        session.ws.ping();
      }
    }
  }

  handleRawMessage(session: ClientSession, rawText: string): void {
    const limit = session.rateLimiter.consume();
    if (!limit.allowed) {
      this.sendError(session, 'RATE_LIMITED', 'errors.rateLimited');
      if (limit.shouldClose) {
        session.ws.close(1008, 'Rate limit exceeded');
      }
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      this.sendError(session, 'INVALID_JSON', 'errors.invalidJson');
      return;
    }

    const validated = ClientMessageSchema.safeParse(parsedJson);
    if (!validated.success) {
      const maybeReqId =
        typeof parsedJson === 'object' &&
        parsedJson !== null &&
        typeof (parsedJson as { requestId?: unknown }).requestId === 'string'
          ? (parsedJson as { requestId: string }).requestId
          : undefined;
      this.sendError(session, 'INVALID_PAYLOAD', 'errors.invalidPayload', undefined, maybeReqId);
      return;
    }

    this.dispatchMessage(session, validated.data);
  }

  handleDisconnect(session: ClientSession): void {
    if (!this.sessionsById.has(session.id)) return;
    this.sessionsById.delete(session.id);

    const room = session.room;
    session.room = null;

    if (!room) return;

    const phase = room.engine.getPhase();
    if (phase === 'waiting') {
      const removed = room.engine.removeWaitingPlayer(session.id);
      if (removed) {
        if (room.engine.getPlayerCount() === 0) {
          this.deleteRoom(room);
        } else {
          this.broadcastToRoom(room, {
            type: 'room_player_left',
            payload: {
              playerId: session.id,
              playerCount: room.engine.getPlayerCount(),
            },
          });
        }
      }
    } else if (phase === 'playing') {
      this.executeElimination(room, session, 'disconnect');
    }
  }

  pushSystemBroadcast(item: SystemBroadcastItem): void {
    const serialized = JSON.stringify({
      type: 'system_broadcast',
      payload: { item },
    } satisfies ServerMessage);
    for (const session of this.sessionsById.values()) {
      this.sendRaw(session, serialized);
    }
  }

  shutdownAll(): void {
    for (const room of this.roomsByName.values()) {
      room.clearTurnTimer();
    }
    this.roomsByName.clear();
    this.publicWaitingRooms.clear();

    for (const session of this.sessionsById.values()) {
      try {
        session.ws.close(1001, 'Server shutting down');
      } catch {
        // ignore close errors during shutdown
      }
    }
    this.sessionsById.clear();
  }

  // --- Synchronous Atomic Message Dispatcher ---

  private dispatchMessage(session: ClientSession, msg: ClientMessage): void {
    switch (msg.type) {
      case 'set_nickname':
        this.onSetNickname(session, msg.payload.nickname, msg.requestId);
        break;
      case 'list_rooms':
        this.onListRooms(session, msg.payload.search, msg.requestId);
        break;
      case 'create_room':
        this.onCreateRoom(
          session,
          msg.payload.roomName,
          msg.payload.capacity,
          msg.payload.password,
          msg.requestId,
        );
        break;
      case 'join_room':
        this.onJoinRoom(session, msg.payload.roomName, msg.payload.password, msg.requestId);
        break;
      case 'leave_room':
        this.onLeaveRoom(session, msg.requestId);
        break;
      case 'play_card':
        this.onPlayCard(
          session,
          msg.payload.handCardCode,
          msg.payload.declaredCardCode,
          msg.requestId,
        );
        break;
      case 'pass_turn':
        this.onPassTurn(session, msg.requestId);
        break;
      case 'give_up':
        this.onGiveUp(session, msg.requestId);
        break;
      case 'request_sync':
        this.onRequestSync(session, msg.requestId);
        break;
      case 'quick_start':
      case 'chat_send':
        this.sendError(
          session,
          'UNSUPPORTED_FEATURE',
          'errors.unsupportedFeature',
          undefined,
          msg.requestId,
        );
        break;
    }
  }

  private onSetNickname(session: ClientSession, rawNickname: string, requestId?: string): void {
    if (session.phase !== 'LOBBY' && session.phase !== 'WAITING') {
      this.sendError(session, 'INVALID_STATE', 'errors.nicknameLocked', undefined, requestId);
      return;
    }

    const trimmed = sanitizeText(rawNickname);
    if (trimmed.length > MAX_NICKNAME_LENGTH || !isCleanText(trimmed)) {
      this.sendError(session, 'INVALID_NICKNAME', 'errors.invalidNickname', undefined, requestId);
      return;
    }

    const nextNick = trimmed.length === 0 ? null : trimmed;
    session.nickname = nextNick;

    this.sendTo(session, {
      type: 'nickname_updated',
      requestId,
      payload: { nickname: nextNick },
    });

    if (session.phase === 'WAITING' && session.room) {
      session.room.engine.setNickname(session.id, nextNick);
      this.broadcastToRoom(
        session.room,
        {
          type: 'player_nickname_changed',
          payload: { playerId: session.id, nickname: nextNick },
        },
        session.id,
      );
    }
  }

  private onListRooms(session: ClientSession, search?: string, requestId?: string): void {
    if (session.phase !== 'LOBBY') {
      this.sendError(session, 'INVALID_STATE', 'errors.invalidState', undefined, requestId);
      return;
    }

    const needle = search ? sanitizeText(search).toLowerCase() : '';
    const rooms: RoomSummary[] = [];

    for (const roomName of this.publicWaitingRooms) {
      const room = this.roomsByName.get(roomName);
      if (!room || room.engine.getPhase() !== 'waiting' || room.hasPassword()) continue;
      if (needle && !room.name.toLowerCase().includes(needle)) continue;
      rooms.push({
        roomName: room.name,
        capacity: room.engine.capacity,
        playerCount: room.engine.getPlayerCount(),
        createdAt: room.createdAt,
      });
    }

    rooms.sort((a, b) => a.roomName.localeCompare(b.roomName));

    this.sendTo(session, {
      type: 'room_list',
      requestId,
      payload: {
        rooms,
        totalCount: rooms.length,
      },
    });
  }

  private onCreateRoom(
    session: ClientSession,
    rawName: string,
    capacity: number,
    password: string | undefined,
    requestId?: string,
  ): void {
    if (session.phase !== 'LOBBY' || session.room !== null) {
      this.sendError(session, 'INVALID_STATE', 'errors.alreadyInRoom', undefined, requestId);
      return;
    }

    const roomName = sanitizeText(rawName);
    if (roomName.length === 0 || roomName.length > MAX_ROOM_NAME_LENGTH || !isCleanText(roomName)) {
      this.sendError(session, 'INVALID_PAYLOAD', 'errors.invalidRoomName', undefined, requestId);
      return;
    }

    if (this.roomsByName.has(roomName)) {
      this.sendError(
        session,
        'ROOM_NAME_TAKEN',
        'errors.roomNameTaken',
        { roomName },
        requestId,
      );
      return;
    }

    if (this.roomsByName.size >= this.config.maxRooms) {
      this.sendError(
        session,
        'SERVER_CAPACITY_REACHED',
        'errors.serverCapacityReached',
        undefined,
        requestId,
      );
      return;
    }

    const room = new GameRoom(roomName, capacity, password, this.config.turnDurationMs);
    const added = room.engine.addWaitingPlayer(session.id, session.nickname);
    if (!added.ok) {
      this.sendError(session, added.code, added.messageKey, undefined, requestId);
      return;
    }

    this.roomsByName.set(roomName, room);
    if (!room.hasPassword()) {
      this.publicWaitingRooms.add(roomName);
    }

    session.room = room;
    session.phase = 'WAITING';

    this.sendTo(session, {
      type: 'room_joined',
      requestId,
      payload: {
        room: room.toSnapshot(),
        isCreator: true,
      },
    });
  }

  private onJoinRoom(
    session: ClientSession,
    rawName: string,
    password: string | undefined,
    requestId?: string,
  ): void {
    if (session.phase !== 'LOBBY' || session.room !== null) {
      this.sendError(session, 'INVALID_STATE', 'errors.alreadyInRoom', undefined, requestId);
      return;
    }

    const roomName = sanitizeText(rawName);
    const room = this.roomsByName.get(roomName);
    if (!room) {
      this.sendError(session, 'ROOM_NOT_FOUND', 'errors.roomNotFound', { roomName }, requestId);
      return;
    }

    if (room.engine.getPhase() !== 'waiting') {
      this.sendError(session, 'ROOM_FULL', 'errors.roomFull', { roomName }, requestId);
      return;
    }

    const pwStatus = room.verifyPassword(password);
    if (pwStatus === 'required') {
      this.sendError(
        session,
        'ROOM_PASSWORD_REQUIRED',
        'errors.roomPasswordRequired',
        { roomName },
        requestId,
      );
      return;
    }
    if (pwStatus === 'invalid') {
      this.sendError(
        session,
        'ROOM_PASSWORD_INVALID',
        'errors.roomPasswordInvalid',
        { roomName },
        requestId,
      );
      return;
    }

    const added = room.engine.addWaitingPlayer(session.id, session.nickname);
    if (!added.ok) {
      this.sendError(session, added.code, added.messageKey, { roomName }, requestId);
      return;
    }

    session.room = room;
    session.phase = 'WAITING';

    const joinedPlayer = room.engine.buildPublicPlayers().find((p) => p.id === session.id)!;

    // Notify existing waiting peers before checking start
    this.broadcastToRoom(
      room,
      {
        type: 'room_player_joined',
        payload: {
          player: joinedPlayer,
          playerCount: room.engine.getPlayerCount(),
        },
      },
      session.id,
    );

    if (added.readyToStart) {
      this.publicWaitingRooms.delete(room.name);
      room.engine.startGame(room.rngInt);
      room.scheduleTurnTimer(() => this.onRoomTurnTimeout(room));

      const snapshot = room.toSnapshot();
      const serverTimeMs = Date.now();

      // Confirm join first to the joiner
      this.sendTo(session, {
        type: 'room_joined',
        requestId,
        payload: {
          room: snapshot,
          isCreator: false,
        },
      });

      // Push personalized game_started with private hand to every seated player
      for (const seat of room.engine.getSeats()) {
        const peer = this.sessionsById.get(seat.id);
        if (!peer) continue;
        peer.phase = 'PLAYING';
        this.sendTo(peer, {
          type: 'game_started',
          payload: {
            room: snapshot,
            yourHand: [...seat.hand],
            serverTimeMs,
          },
        });
      }
    } else {
      this.sendTo(session, {
        type: 'room_joined',
        requestId,
        payload: {
          room: room.toSnapshot(),
          isCreator: false,
        },
      });
    }
  }

  private onLeaveRoom(session: ClientSession, requestId?: string): void {
    if (session.phase === 'POST_GAME') {
      // Player already finished; detach cleanly back to LOBBY
      session.room = null;
      session.phase = 'LOBBY';
      this.sendTo(session, { type: 'left_room', requestId, payload: {} });
      return;
    }

    if (session.phase !== 'WAITING' || !session.room) {
      this.sendError(session, 'INVALID_STATE', 'errors.cannotLeaveNow', undefined, requestId);
      return;
    }

    const room = session.room;
    room.engine.removeWaitingPlayer(session.id);
    session.room = null;
    session.phase = 'LOBBY';

    this.sendTo(session, { type: 'left_room', requestId, payload: {} });

    if (room.engine.getPlayerCount() === 0) {
      this.deleteRoom(room);
    } else {
      this.broadcastToRoom(room, {
        type: 'room_player_left',
        payload: {
          playerId: session.id,
          playerCount: room.engine.getPlayerCount(),
        },
      });
    }
  }

  private onPlayCard(
    session: ClientSession,
    handCardCode: number,
    declaredCardCode: number | undefined,
    requestId?: string,
  ): void {
    if (session.phase !== 'PLAYING' || !session.room) {
      this.sendError(session, 'INVALID_STATE', 'errors.notPlaying', undefined, requestId);
      return;
    }

    const room = session.room;
    const outcome = room.engine.playCard(
      session.id,
      handCardCode,
      declaredCardCode,
      room.rngInt,
    );

    if (!outcome.ok) {
      this.sendError(session, outcome.code, outcome.messageKey, undefined, requestId);
      return;
    }

    const turnDeadlineMs = outcome.gameOver
      ? null
      : room.scheduleTurnTimer(() => this.onRoomTurnTimeout(room));
    if (outcome.gameOver) {
      room.clearTurnTimer();
    }

    // Actor message includes private drawnCardCode (if Half-match) + requestId
    this.sendTo(session, {
      type: 'card_played',
      requestId,
      payload: {
        actorId: outcome.actorId,
        action: outcome.action,
        playedCardCode: outcome.playedCardCode,
        wasWild: outcome.wasWild,
        actorCardCount: outcome.actorCardCount,
        drawnCardCode: outcome.drawnCardCode,
        nextTurnPlayerId: outcome.nextTurnPlayerId,
        turnDeadlineMs,
        winnerRank: outcome.winnerRank,
        interceptedPlayerId: outcome.interceptedPlayerId,
      },
    });

    // Broadcast peer message WITHOUT drawnCardCode (pre-serialized once!)
    this.broadcastToRoom(
      room,
      {
        type: 'card_played',
        payload: {
          actorId: outcome.actorId,
          action: outcome.action,
          playedCardCode: outcome.playedCardCode,
          wasWild: outcome.wasWild,
          actorCardCount: outcome.actorCardCount,
          nextTurnPlayerId: outcome.nextTurnPlayerId,
          turnDeadlineMs,
          winnerRank: outcome.winnerRank,
          interceptedPlayerId: outcome.interceptedPlayerId,
        },
      },
      session.id,
    );

    // If actor won (and game continues), actor transitions to POST_GAME
    if (outcome.winnerRank !== undefined && !outcome.gameOver) {
      session.phase = 'POST_GAME';
    }

    if (outcome.gameOver && outcome.rankings) {
      this.finalizeFinishedRoom(room, outcome.rankings);
    }
  }

  private onPassTurn(session: ClientSession, requestId?: string): void {
    if (session.phase !== 'PLAYING' || !session.room) {
      this.sendError(session, 'INVALID_STATE', 'errors.notPlaying', undefined, requestId);
      return;
    }

    const room = session.room;
    const outcome = room.engine.passTurn(session.id, 'manual', room.rngInt);
    if (!outcome.ok) {
      this.sendError(session, outcome.code, outcome.messageKey, undefined, requestId);
      return;
    }

    const turnDeadlineMs = room.scheduleTurnTimer(() => this.onRoomTurnTimeout(room));

    this.sendTo(session, {
      type: 'turn_passed',
      requestId,
      payload: {
        actorId: outcome.actorId,
        reason: outcome.reason,
        generatedCardCode: outcome.generatedCardCode,
        nextTurnPlayerId: outcome.nextTurnPlayerId,
        turnDeadlineMs,
      },
    });

    this.broadcastToRoom(
      room,
      {
        type: 'turn_passed',
        payload: {
          actorId: outcome.actorId,
          reason: outcome.reason,
          generatedCardCode: outcome.generatedCardCode,
          nextTurnPlayerId: outcome.nextTurnPlayerId,
          turnDeadlineMs,
        },
      },
      session.id,
    );
  }

  private onRoomTurnTimeout(room: GameRoom): void {
    if (room.engine.getPhase() !== 'playing') return;
    const currentId = room.engine.getCurrentTurnPlayerId();
    if (currentId === null) return;

    const outcome = room.engine.passTurn(currentId, 'timeout', room.rngInt);
    if (!outcome.ok) return;

    const turnDeadlineMs = room.scheduleTurnTimer(() => this.onRoomTurnTimeout(room));
    this.broadcastToRoom(room, {
      type: 'turn_passed',
      payload: {
        actorId: outcome.actorId,
        reason: 'timeout',
        generatedCardCode: outcome.generatedCardCode,
        nextTurnPlayerId: outcome.nextTurnPlayerId,
        turnDeadlineMs,
      },
    });
  }

  private onGiveUp(session: ClientSession, requestId?: string): void {
    if (session.phase !== 'PLAYING' || !session.room) {
      this.sendError(session, 'INVALID_STATE', 'errors.notPlaying', undefined, requestId);
      return;
    }
    this.executeElimination(session.room, session, 'give_up', requestId);
  }

  private executeElimination(
    room: GameRoom,
    session: ClientSession,
    reason: 'give_up' | 'disconnect',
    requestId?: string,
  ): void {
    const outcome = room.engine.eliminatePlayer(session.id, reason);
    if (!outcome.ok) {
      if (reason === 'give_up') {
        this.sendError(session, outcome.code, outcome.messageKey, undefined, requestId);
      }
      return;
    }

    const turnDeadlineMs = outcome.gameOver
      ? null
      : room.scheduleTurnTimer(() => this.onRoomTurnTimeout(room));
    if (outcome.gameOver) {
      room.clearTurnTimer();
    }

    if (reason === 'give_up') {
      session.phase = 'POST_GAME';
      this.sendTo(session, {
        type: 'player_eliminated',
        requestId,
        payload: {
          playerId: outcome.playerId,
          reason,
          rank: outcome.rank,
          nextTurnPlayerId: outcome.nextTurnPlayerId,
          turnDeadlineMs,
        },
      });
    }

    this.broadcastToRoom(
      room,
      {
        type: 'player_eliminated',
        payload: {
          playerId: outcome.playerId,
          reason,
          rank: outcome.rank,
          nextTurnPlayerId: outcome.nextTurnPlayerId,
          turnDeadlineMs,
        },
      },
      session.id,
    );

    if (outcome.gameOver && outcome.rankings) {
      this.finalizeFinishedRoom(room, outcome.rankings, outcome.lastStandingWinnerId);
    }
  }

  private onRequestSync(session: ClientSession, requestId?: string): void {
    if (!session.room) {
      this.sendError(session, 'INVALID_STATE', 'errors.notInRoom', undefined, requestId);
      return;
    }
    const hand = session.room.engine.getHand(session.id);
    this.sendTo(session, {
      type: 'state_sync',
      requestId,
      payload: {
        room: session.room.toSnapshot(),
        yourHand: [...hand],
        serverTimeMs: Date.now(),
      },
    });
  }

  private finalizeFinishedRoom(
    room: GameRoom,
    rankings: NonNullable<Extract<ReturnType<GameRoom['engine']['playCard']>, { ok: true }>['rankings']>,
    lastStandingWinnerId?: number,
  ): void {
    room.clearTurnTimer();

    this.broadcastToRoom(room, {
      type: 'game_over',
      payload: {
        rankings,
        lastStandingWinnerId,
      },
    });

    // Release room name immediately and transition all seated players to POST_GAME
    for (const seat of room.engine.getSeats()) {
      const peer = this.sessionsById.get(seat.id);
      if (peer && peer.room === room) {
        peer.room = null;
        peer.phase = 'POST_GAME';
      }
    }

    this.deleteRoom(room);
  }

  private deleteRoom(room: GameRoom): void {
    room.clearTurnTimer();
    this.publicWaitingRooms.delete(room.name);
    if (this.roomsByName.get(room.name) === room) {
      this.roomsByName.delete(room.name);
    }
  }

  // --- Low-Overhead Serialization & Delivery ---

  private broadcastToRoom(room: GameRoom, message: ServerMessage, excludePlayerId?: number): void {
    const serialized = JSON.stringify(message);
    for (const seat of room.engine.getSeats()) {
      if (seat.id === excludePlayerId) continue;
      const peer = this.sessionsById.get(seat.id);
      if (!peer) continue;
      // Only send to sockets still associated with this room (including active & post-game observers)
      if (peer.room !== room) continue;
      this.sendRaw(peer, serialized);
    }
  }

  private sendTo(session: ClientSession, message: ServerMessage): void {
    this.sendRaw(session, JSON.stringify(message));
  }

  private sendRaw(session: ClientSession, serialized: string): void {
    if (session.ws.readyState !== session.ws.OPEN) return;
    if (session.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      session.ws.close(1008, 'Slow consumer');
      return;
    }
    session.ws.send(serialized);
  }

  private sendError(
    session: ClientSession,
    code: ErrorCode,
    messageKey: string,
    params?: Record<string, string | number>,
    requestId?: string,
  ): void {
    this.sendTo(session, {
      type: 'error',
      requestId,
      payload: { code, messageKey, params },
    });
  }
}
