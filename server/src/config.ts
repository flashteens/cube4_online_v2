/**
 * Cube4 Online Server Configuration
 * Author: FlashTeens
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TURN_DURATION_MS } from '@cube4/shared';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
// server/dist (or server/src) -> repo root is two levels up
const REPO_ROOT = path.resolve(MODULE_DIR, '../..');

function resolveDirWithFallback(raw: string): string {
  const fromCwd = path.resolve(process.cwd(), raw);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromRepo = path.resolve(REPO_ROOT, raw);
  if (fs.existsSync(fromRepo)) return fromRepo;
  return fromCwd;
}

export interface ServerConfig {
  host: string;
  port: number;
  adminHost: string;
  adminPort: number;
  adminToken: string | null;
  corsOrigin: string;
  turnDurationMs: number;
  botVoteMaxWaitMs: number;
  botVoteIdleJoinMs: number;
  maxConnections: number;
  maxRooms: number;
  dataDir: string;
  staticWebsiteDir: string | null;
  staticPlayDir: string | null;
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  version: string;
}

function intEnv(name: string, fallback: number, min = 0): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return parsed;
}

export function loadServerConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const unifiedFlag =
    process.argv.includes('--unified') ||
    process.env.UNIFIED === '1' ||
    process.env.UNIFIED === 'true';

  const dataDirRaw = process.env.DATA_DIR || './server/data';
  const websiteDir = process.env.STATIC_WEBSITE_DIR
    ? resolveDirWithFallback(process.env.STATIC_WEBSITE_DIR)
    : unifiedFlag
      ? path.join(REPO_ROOT, 'website', 'dist')
      : null;
  const playDir = process.env.STATIC_PLAY_DIR
    ? resolveDirWithFallback(process.env.STATIC_PLAY_DIR)
    : unifiedFlag
      ? path.join(REPO_ROOT, 'play', 'dist')
      : null;

  return {
    host: process.env.HOST || '0.0.0.0',
    port: intEnv('PORT', 8080, 0),
    adminHost: process.env.ADMIN_HOST || '127.0.0.1',
    adminPort: intEnv('ADMIN_PORT', 8081, 0),
    adminToken: process.env.ADMIN_TOKEN ? process.env.ADMIN_TOKEN : null,
    corsOrigin: process.env.CORS_ORIGIN || '*',
    turnDurationMs: intEnv('TURN_DURATION_MS', DEFAULT_TURN_DURATION_MS, 200),
    botVoteMaxWaitMs: intEnv('BOT_VOTE_MAX_WAIT_MS', 20_000, 50),
    botVoteIdleJoinMs: intEnv('BOT_VOTE_IDLE_JOIN_MS', 10_000, 50),
    maxConnections: intEnv('MAX_CONNECTIONS', 2000, 2),
    maxRooms: intEnv('MAX_ROOMS', 500, 1),
    dataDir: path.resolve(dataDirRaw),
    staticWebsiteDir: websiteDir,
    staticPlayDir: playDir,
    heartbeatIntervalMs: intEnv('HEARTBEAT_INTERVAL_MS', 15_000, 1000),
    heartbeatTimeoutMs: intEnv('HEARTBEAT_TIMEOUT_MS', 30_000, 2000),
    version: '2.0.0',
    ...overrides,
  };
}
