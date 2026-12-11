/**
 * Cube4 Online — Public HTTP + WebSocket Server & Protected Admin HTTP API
 * Author: FlashTeens
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { MAX_WS_PAYLOAD_BYTES } from '@cube4/shared';
import { FileBroadcastStore, type IBroadcastStore } from './broadcastStore.js';
import type { ServerConfig } from './config.js';
import { Cube4GameServer } from './gameServer.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res: ServerResponse, statusCode: number, body: unknown, corsOrigin?: string): void {
  const payload = JSON.stringify(body);
  const headers: Record<string, string | number> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  };
  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
    headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  res.writeHead(statusCode, headers);
  res.end(payload);
}

function serveStaticDirectory(
  reqPath: string,
  mountPrefix: string,
  rootDir: string,
  res: ServerResponse,
): boolean {
  let rel = reqPath.slice(mountPrefix.length);
  if (rel === '' || rel === '/') rel = '/index.html';
  // Prevent path traversal
  const normalized = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '');
  let target = path.join(rootDir, normalized);

  if (!target.startsWith(rootDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // SPA fallback to index.html if path has no file extension
    if (!path.extname(target)) {
      target = path.join(rootDir, 'index.html');
    }
  }

  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    return false;
  }

  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(target);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
  });
  fs.createReadStream(target).pipe(res);
  return true;
}

function readJsonBody(req: IncomingMessage, maxBytes = 16_384): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf-8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function verifyBearerToken(authHeader: string | undefined, expectedToken: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice('Bearer '.length);
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(expectedToken, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface RunningCube4Server {
  readonly config: ServerConfig;
  readonly gameServer: Cube4GameServer;
  readonly broadcastStore: IBroadcastStore;
  readonly publicServer: http.Server;
  readonly adminServer: http.Server;
  readonly wss: WebSocketServer;
  readonly publicPort: number;
  readonly adminPort: number;
  close(): Promise<void>;
}

export async function startCube4Server(
  config: ServerConfig,
  customBroadcastStore?: IBroadcastStore,
): Promise<RunningCube4Server> {
  const broadcastStore = customBroadcastStore ?? new FileBroadcastStore(config.dataDir);
  const gameServer = new Cube4GameServer(config, broadcastStore);

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  wss.on('connection', (ws) => {
    const session = gameServer.registerConnection(ws);

    ws.on('pong', () => {
      gameServer.handlePong(session);
    });

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        ws.close(1003, 'Binary frames not supported');
        return;
      }
      const text = typeof data === 'string' ? data : data.toString('utf-8');
      gameServer.handleRawMessage(session, text);
    });

    ws.on('close', () => {
      gameServer.handleDisconnect(session);
    });

    ws.on('error', () => {
      gameServer.handleDisconnect(session);
    });
  });

  // Public HTTP Server (/api/health, /ws upgrade, optional static hosting)
  const publicServer = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (pathname === '/api/health') {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': config.corsOrigin,
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
        res.end();
        return;
      }
      if (req.method !== 'GET') {
        sendJson(res, 405, { error: 'Method not allowed' }, config.corsOrigin);
        return;
      }
      sendJson(res, 200, gameServer.getHealthSnapshot(), config.corsOrigin);
      return;
    }

    // Optional unified static hosting
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (config.staticPlayDir && (pathname === '/play' || pathname.startsWith('/play/'))) {
        if (pathname === '/play') {
          res.writeHead(301, { Location: '/play/' });
          res.end();
          return;
        }
        if (serveStaticDirectory(pathname, '/play', config.staticPlayDir, res)) {
          return;
        }
      }
      if (config.staticWebsiteDir) {
        if (serveStaticDirectory(pathname, '', config.staticWebsiteDir, res)) {
          return;
        }
      }
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  publicServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    if (gameServer.getConnectionCount() >= config.maxConnections) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  // Protected Admin Broadcast HTTP Server
  const adminServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (!config.adminToken) {
      sendJson(res, 503, { error: 'Admin API disabled (ADMIN_TOKEN not configured)' });
      return;
    }

    if (!verifyBearerToken(req.headers.authorization, config.adminToken)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    if (pathname === '/admin/broadcasts' && req.method === 'GET') {
      sendJson(res, 200, { broadcasts: broadcastStore.getAll() });
      return;
    }

    if (
      (pathname === '/admin/broadcast' || pathname === '/admin/broadcasts') &&
      req.method === 'POST'
    ) {
      try {
        const body = (await readJsonBody(req)) as { message?: unknown };
        if (typeof body.message !== 'string') {
          sendJson(res, 400, { error: 'Field "message" (string) is required' });
          return;
        }
        const trimmed = body.message.trim();
        if (trimmed.length === 0 || trimmed.length > 500) {
          sendJson(res, 400, { error: 'Message must be between 1 and 500 characters' });
          return;
        }
        const item = broadcastStore.append(trimmed);
        gameServer.pushSystemBroadcast(item);
        sendJson(res, 201, { item });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'BAD_REQUEST';
        sendJson(res, msg === 'BODY_TOO_LARGE' ? 413 : 400, { error: msg });
      }
      return;
    }

    if (pathname === '/admin/broadcasts' && req.method === 'DELETE') {
      const cleared = broadcastStore.clearAll();
      sendJson(res, 200, { cleared });
      return;
    }

    if (pathname.startsWith('/admin/broadcasts/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/admin/broadcasts/'.length));
      const removed = broadcastStore.removeById(id);
      sendJson(res, removed ? 200 : 404, { removed });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  const heartbeatInterval = setInterval(() => {
    gameServer.runHeartbeatSweep();
  }, config.heartbeatIntervalMs);
  heartbeatInterval.unref();

  await new Promise<void>((resolve, reject) => {
    publicServer.once('error', reject);
    publicServer.listen(config.port, config.host, () => {
      publicServer.off('error', reject);
      resolve();
    });
  });

  await new Promise<void>((resolve, reject) => {
    adminServer.once('error', reject);
    adminServer.listen(config.adminPort, config.adminHost, () => {
      adminServer.off('error', reject);
      resolve();
    });
  });

  const pubAddr = publicServer.address();
  const admAddr = adminServer.address();
  const publicPort = typeof pubAddr === 'object' && pubAddr ? pubAddr.port : config.port;
  const adminPort = typeof admAddr === 'object' && admAddr ? admAddr.port : config.adminPort;

  const close = async (): Promise<void> => {
    clearInterval(heartbeatInterval);
    gameServer.shutdownAll();
    await Promise.all([
      new Promise<void>((resolve) => wss.close(() => resolve())),
      new Promise<void>((resolve) => publicServer.close(() => resolve())),
      new Promise<void>((resolve) => adminServer.close(() => resolve())),
    ]);
  };

  return {
    config,
    gameServer,
    broadcastStore,
    publicServer,
    adminServer,
    wss,
    publicPort,
    adminPort,
    close,
  };
}
