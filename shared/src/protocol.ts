/**
 * Cube4 Online — Strongly-Typed JSON WebSocket Protocol & Zod Schemas
 * Author: FlashTeens
 */
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;
export const DEFAULT_TURN_DURATION_MS = 20_000;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 20;
export const MIN_PASSWORD_LENGTH = 6;
export const MAX_PASSWORD_LENGTH = 32;
export const MAX_ROOM_NAME_LENGTH = 32;
export const MAX_NICKNAME_LENGTH = 20;
export const MAX_WS_PAYLOAD_BYTES = 8_192;

// Disallow ASCII control characters (0x00-0x1F, 0x7F)
const NO_CONTROL_CHARS = /^[^\x00-\x1f\x7f]*$/;

export function sanitizeText(raw: string): string {
  return raw.trim();
}

export function isCleanText(text: string): boolean {
  return NO_CONTROL_CHARS.test(text);
}

export type PlayerStatus = 'waiting' | 'playing' | 'won' | 'forfeited' | 'lost';
export type RoomPhase = 'waiting' | 'playing' | 'finished';
export type PlayActionKind = 'match' | 'half_match' | 'cut';
export type PassReason = 'manual' | 'timeout';
export type EliminationReason = 'give_up' | 'disconnect';

export type ErrorCode =
  | 'INVALID_JSON'
  | 'INVALID_PAYLOAD'
  | 'INVALID_STATE'
  | 'RATE_LIMITED'
  | 'INVALID_NICKNAME'
  | 'ROOM_NAME_TAKEN'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'ROOM_PASSWORD_REQUIRED'
  | 'ROOM_PASSWORD_INVALID'
  | 'SERVER_CAPACITY_REACHED'
  | 'INVALID_TURN'
  | 'INVALID_CARD'
  | 'CARD_NOT_IN_HAND'
  | 'WILD_DECLARATION_REQUIRED'
  | 'BOT_VOTE_NOT_OPEN'
  | 'UNSUPPORTED_FEATURE'
  | 'INTERNAL_ERROR';

export interface PublicPlayerInfo {
  id: number;
  nickname: string | null;
  cardCount: number;
  status: PlayerStatus;
  rank: number | null;
  isBot?: boolean;
  botIndex?: number;
}

export interface RoomSummary {
  roomName: string;
  capacity: number;
  playerCount: number;
  createdAt: number;
}

export interface BotFillVoteState {
  active: boolean;
  agreedPlayerIds: number[];
}

export interface RoomSnapshot {
  roomName: string;
  capacity: number;
  hasPassword: boolean;
  phase: RoomPhase;
  botVote?: BotFillVoteState;
  players: PublicPlayerInfo[];
  tableCard: number | null;
  tableCardWasWild: boolean;
  currentTurnPlayerId: number | null;
  turnDeadlineMs: number | null;
  turnDurationMs: number;
}

export interface SystemBroadcastItem {
  id: string;
  message: string;
  createdAt: number;
}

export interface FinalRankingEntry {
  playerId: number;
  nickname: string | null;
  rank: number;
  outcome: 'won' | 'lost' | 'forfeited';
  isBot?: boolean;
  botIndex?: number;
}

// --- Client-to-Server (C2S) Schemas ---

const RequestIdSchema = z.string().max(64).optional();

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('set_nickname'),
    requestId: RequestIdSchema,
    payload: z.object({
      nickname: z.string().max(MAX_NICKNAME_LENGTH * 2),
    }),
  }),
  z.object({
    type: z.literal('list_rooms'),
    requestId: RequestIdSchema,
    payload: z
      .object({
        search: z.string().max(40).optional(),
      })
      .default({}),
  }),
  z.object({
    type: z.literal('create_room'),
    requestId: RequestIdSchema,
    payload: z.object({
      roomName: z.string().min(1).max(MAX_ROOM_NAME_LENGTH * 2),
      capacity: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
      password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH).optional(),
    }),
  }),
  z.object({
    type: z.literal('join_room'),
    requestId: RequestIdSchema,
    payload: z.object({
      roomName: z.string().min(1).max(MAX_ROOM_NAME_LENGTH * 2),
      password: z.string().max(MAX_PASSWORD_LENGTH).optional(),
    }),
  }),
  z.object({
    type: z.literal('leave_room'),
    requestId: RequestIdSchema,
    payload: z.object({}).default({}),
  }),
  z.object({
    type: z.literal('vote_fill_bots'),
    requestId: RequestIdSchema,
    payload: z.object({}).default({}),
  }),
  z.object({
    type: z.literal('play_card'),
    requestId: RequestIdSchema,
    payload: z.object({
      handCardCode: z.number().int().min(0).max(64),
      declaredCardCode: z.number().int().min(0).max(63).optional(),
    }),
  }),
  z.object({
    type: z.literal('pass_turn'),
    requestId: RequestIdSchema,
    payload: z.object({}).default({}),
  }),
  z.object({
    type: z.literal('give_up'),
    requestId: RequestIdSchema,
    payload: z.object({}).default({}),
  }),
  z.object({
    type: z.literal('request_sync'),
    requestId: RequestIdSchema,
    payload: z.object({}).default({}),
  }),
  // Reserved Post-MVP types
  z.object({
    type: z.literal('quick_start'),
    requestId: RequestIdSchema,
    payload: z
      .object({
        preferredMinPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS).optional(),
        preferredMaxPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS).optional(),
      })
      .default({}),
  }),
  z.object({
    type: z.literal('chat_send'),
    requestId: RequestIdSchema,
    payload: z.object({
      text: z.string().min(1).max(200),
    }),
  }),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// --- Server-to-Client (S2C) Discriminated Union ---

export type ServerMessage =
  | {
      type: 'welcome';
      requestId?: string;
      payload: {
        playerId: number;
        protocolVersion: number;
        serverVersion: string;
        serverTimeMs: number;
        turnDurationMs: number;
        broadcasts: SystemBroadcastItem[];
      };
    }
  | {
      type: 'nickname_updated';
      requestId?: string;
      payload: {
        nickname: string | null;
      };
    }
  | {
      type: 'player_nickname_changed';
      payload: {
        playerId: number;
        nickname: string | null;
      };
    }
  | {
      type: 'room_list';
      requestId?: string;
      payload: {
        rooms: RoomSummary[];
        totalCount: number;
      };
    }
  | {
      type: 'room_joined';
      requestId?: string;
      payload: {
        room: RoomSnapshot;
        isCreator: boolean;
      };
    }
  | {
      type: 'room_player_joined';
      payload: {
        player: PublicPlayerInfo;
        playerCount: number;
        botVote?: BotFillVoteState;
      };
    }
  | {
      type: 'room_player_left';
      payload: {
        playerId: number;
        playerCount: number;
        botVote?: BotFillVoteState;
      };
    }
  | {
      type: 'bot_vote_updated';
      payload: {
        active: boolean;
        agreedPlayerIds: number[];
        newlyOpened?: boolean;
      };
    }
  | {
      type: 'left_room';
      requestId?: string;
      payload: Record<string, never>;
    }
  | {
      type: 'system_broadcast';
      payload: {
        item: SystemBroadcastItem;
      };
    }
  | {
      type: 'game_started';
      payload: {
        room: RoomSnapshot;
        yourHand: number[];
        serverTimeMs: number;
      };
    }
  | {
      type: 'card_played';
      requestId?: string;
      payload: {
        actorId: number;
        action: PlayActionKind;
        playedCardCode: number;
        wasWild: boolean;
        actorCardCount: number;
        drawnCardCode?: number;
        nextTurnPlayerId: number | null;
        turnDeadlineMs: number | null;
        winnerRank?: number;
        interceptedPlayerId?: number | null;
      };
    }
  | {
      type: 'turn_passed';
      requestId?: string;
      payload: {
        actorId: number;
        reason: PassReason;
        generatedCardCode: number;
        nextTurnPlayerId: number;
        turnDeadlineMs: number;
      };
    }
  | {
      type: 'player_eliminated';
      requestId?: string;
      payload: {
        playerId: number;
        reason: EliminationReason;
        rank: number;
        nextTurnPlayerId: number | null;
        turnDeadlineMs: number | null;
      };
    }
  | {
      type: 'game_over';
      payload: {
        rankings: FinalRankingEntry[];
        lastStandingWinnerId?: number;
      };
    }
  | {
      type: 'state_sync';
      requestId?: string;
      payload: {
        room: RoomSnapshot;
        yourHand: number[];
        serverTimeMs: number;
      };
    }
  | {
      type: 'error';
      requestId?: string;
      payload: {
        code: ErrorCode;
        messageKey: string;
        params?: Record<string, string | number>;
      };
    };

export interface HealthResponse {
  status: 'ok';
  version: string;
  protocolVersion: number;
  uptimeSeconds: number;
  onlinePlayers: number;
  activeRooms: number;
  waitingRooms: number;
}
