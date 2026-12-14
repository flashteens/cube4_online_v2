import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  isRegularCard,
  type ClientMessage,
  type HealthResponse,
  type ServerMessage,
} from '@cube4/shared';
import { loadServerConfig } from '../src/config.js';
import { startCube4Server, type RunningCube4Server } from '../src/httpServer.js';

class TestClient {
  readonly ws: WebSocket;
  private readonly queue: ServerMessage[] = [];
  private readonly waiters: Array<{
    pred: (m: ServerMessage) => boolean;
    resolve: (m: ServerMessage) => void;
    reject: (e: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString('utf-8')) as ServerMessage;
      const idx = this.waiters.findIndex((w) => w.pred(msg));
      if (idx !== -1) {
        const w = this.waiters.splice(idx, 1)[0]!;
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        this.queue.push(msg);
      }
    });
  }

  static connect(port: number): Promise<TestClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      ws.once('open', () => resolve(new TestClient(ws)));
      ws.once('error', reject);
    });
  }

  send(msg: ClientMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  next<T extends ServerMessage['type']>(
    type: T,
    timeoutMs = 3000,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const idx = this.queue.findIndex((m) => m.type === type);
    if (idx !== -1) {
      return Promise.resolve(this.queue.splice(idx, 1)[0] as Extract<ServerMessage, { type: T }>);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Timed out waiting for message "${type}"`)),
        timeoutMs,
      );
      this.waiters.push({
        pred: (m) => m.type === type,
        resolve: (m) => resolve(m as Extract<ServerMessage, { type: T }>),
        reject,
        timer,
      });
    });
  }

  close(): void {
    this.ws.close();
  }
}

describe('@cube4/server integration', () => {
  let running: RunningCube4Server | null = null;
  let tmpDir: string | null = null;

  afterEach(async () => {
    if (running) {
      await running.close();
      running = null;
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  async function boot(overrides: Partial<ReturnType<typeof loadServerConfig>> = {}) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cube4-srv-'));
    const cfg = loadServerConfig({
      host: '127.0.0.1',
      port: 0,
      adminHost: '127.0.0.1',
      adminPort: 0,
      adminToken: 'test-admin-secret',
      dataDir: tmpDir,
      turnDurationMs: 600,
      ...overrides,
    });
    running = await startCube4Server(cfg);
    return running;
  }

  it('handles full 2-player room lifecycle, timeout auto-pass, give up, and return to lobby', async () => {
    const srv = await boot({ turnDurationMs: 350 });

    const c1 = await TestClient.connect(srv.publicPort);
    const w1 = await c1.next('welcome');
    expect(w1.payload.playerId).toBe(1);

    const c2 = await TestClient.connect(srv.publicPort);
    const w2 = await c2.next('welcome');
    expect(w2.payload.playerId).toBe(2);

    // Nickname
    c1.send({ type: 'set_nickname', payload: { nickname: 'FlashTeens' } });
    const n1 = await c1.next('nickname_updated');
    expect(n1.payload.nickname).toBe('FlashTeens');

    // Create public room
    c1.send({ type: 'create_room', payload: { roomName: 'Arena', capacity: 2 } });
    const rj1 = await c1.next('room_joined');
    expect(rj1.payload.isCreator).toBe(true);
    expect(rj1.payload.room.phase).toBe('waiting');

    // Browse public rooms
    c2.send({ type: 'list_rooms', payload: {} });
    const list = await c2.next('room_list');
    expect(list.payload.rooms.map((r) => r.roomName)).toEqual(['Arena']);

    // Join fills room -> starts game
    c2.send({ type: 'join_room', payload: { roomName: 'Arena' } });
    const rj2 = await c2.next('room_joined');
    expect(rj2.payload.isCreator).toBe(false);
    const [gs1, gs2] = await Promise.all([c1.next('game_started'), c2.next('game_started')]);
    expect(gs1.payload.yourHand).toHaveLength(4);
    expect(gs2.payload.yourHand).toHaveLength(4);

    // Verify /api/health reports 2 online players & 1 active room
    const healthRes = await fetch(`http://127.0.0.1:${srv.publicPort}/api/health`);
    const health = (await healthRes.json()) as HealthResponse;
    expect(health.status).toBe('ok');
    expect(health.onlinePlayers).toBe(2);
    expect(health.activeRooms).toBe(1);

    // Wait for server-authoritative timeout auto-pass (350ms)
    const [tp1, tp2] = await Promise.all([c1.next('turn_passed'), c2.next('turn_passed')]);
    expect(tp1.payload.reason).toBe('timeout');
    expect(tp2.payload.reason).toBe('timeout');
    expect(isRegularCard(tp1.payload.generatedCardCode)).toBe(true);

    // Player 1 gives up -> Player 2 wins last standing -> room name released!
    c1.send({ type: 'give_up', payload: {} });
    const [go1, go2] = await Promise.all([c1.next('game_over'), c2.next('game_over')]);
    expect(go1.payload.lastStandingWinnerId).toBe(2);
    expect(go2.payload.rankings).toHaveLength(2);

    // Both return to lobby without disconnecting
    c1.send({ type: 'leave_room', payload: {} });
    c2.send({ type: 'leave_room', payload: {} });
    await Promise.all([c1.next('left_room'), c2.next('left_room')]);

    // Room name "Arena" is immediately reusable
    c2.send({ type: 'create_room', payload: { roomName: 'Arena', capacity: 2 } });
    const recreated = await c2.next('room_joined');
    expect(recreated.payload.isCreator).toBe(true);

    c1.close();
    c2.close();
  });

  it('enforces room passwords and hides password rooms from public list', async () => {
    const srv = await boot();
    const c1 = await TestClient.connect(srv.publicPort);
    await c1.next('welcome');
    const c2 = await TestClient.connect(srv.publicPort);
    await c2.next('welcome');

    c1.send({
      type: 'create_room',
      payload: { roomName: 'Secret', capacity: 2, password: 'my-password' },
    });
    await c1.next('room_joined');

    c2.send({ type: 'list_rooms', payload: {} });
    const list = await c2.next('room_list');
    expect(list.payload.rooms).toHaveLength(0);

    // Join without password
    c2.send({ type: 'join_room', payload: { roomName: 'Secret' } });
    const errReq = await c2.next('error');
    expect(errReq.payload.code).toBe('ROOM_PASSWORD_REQUIRED');

    // Join with wrong password
    c2.send({ type: 'join_room', payload: { roomName: 'Secret', password: 'wrong-password' } });
    const errInv = await c2.next('error');
    expect(errInv.payload.code).toBe('ROOM_PASSWORD_INVALID');

    // Join with correct password
    c2.send({ type: 'join_room', payload: { roomName: 'Secret', password: 'my-password' } });
    await c2.next('game_started');

    c1.close();
    c2.close();
  });

  it('persists Admin Broadcasts and pushes them live and on new connection', async () => {
    const srv = await boot();
    const c1 = await TestClient.connect(srv.publicPort);
    await c1.next('welcome');

    // Reject unauthenticated admin request
    const unauth = await fetch(`http://127.0.0.1:${srv.adminPort}/admin/broadcast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Nope' }),
    });
    expect(unauth.status).toBe(401);

    // Send authenticated broadcast
    const ok = await fetch(`http://127.0.0.1:${srv.adminPort}/admin/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-admin-secret',
      },
      body: JSON.stringify({ message: 'Welcome to Cube4 v2!' }),
    });
    expect(ok.status).toBe(201);

    const liveBc = await c1.next('system_broadcast');
    expect(liveBc.payload.item.message).toBe('Welcome to Cube4 v2!');

    // New client receives persisted broadcast in welcome
    const c2 = await TestClient.connect(srv.publicPort);
    const w2 = await c2.next('welcome');
    expect(w2.payload.broadcasts.map((b) => b.message)).toEqual(['Welcome to Cube4 v2!']);

    c1.close();
    c2.close();
  });

  it('opens bot-fill vote on wait timeout, preserves votes across join/leave, starts on unanimity, and cleans up on human exit', async () => {
    const srv = await boot({
      turnDurationMs: 6000,
      botVoteIdleJoinMs: 120,
      botVoteMaxWaitMs: 300,
    });

    const c1 = await TestClient.connect(srv.publicPort);
    const w1 = await c1.next('welcome');
    const c2 = await TestClient.connect(srv.publicPort);
    const w2 = await c2.next('welcome');
    const c3 = await TestClient.connect(srv.publicPort);
    const w3 = await c3.next('welcome');

    // c1 creates a 5-player room, c2 joins immediately -> 2/5 waiting
    c1.send({ type: 'create_room', payload: { roomName: 'VoteArena', capacity: 5 } });
    const rj1 = await c1.next('room_joined');
    expect(rj1.payload.room.botVote?.active).toBe(false);

    c2.send({ type: 'join_room', payload: { roomName: 'VoteArena' } });
    await c2.next('room_joined');
    await c1.next('room_player_joined');

    // Voting before prompt opens is rejected
    c1.send({ type: 'vote_fill_bots', payload: {} });
    const earlyErr = await c1.next('error');
    expect(earlyErr.payload.code).toBe('BOT_VOTE_NOT_OPEN');

    // After idleJoinMs (120ms), system opens bot-fill vote for all seated players
    const [open1, open2] = await Promise.all([
      c1.next('bot_vote_updated'),
      c2.next('bot_vote_updated'),
    ]);
    expect(open1.payload.active).toBe(true);
    expect(open1.payload.newlyOpened).toBe(true);
    expect(open1.payload.agreedPlayerIds).toEqual([]);
    expect(open2.payload.active).toBe(true);

    // c1 votes yes -> 1/2
    c1.send({ type: 'vote_fill_bots', payload: {} });
    const [v1a, v1b] = await Promise.all([
      c1.next('bot_vote_updated'),
      c2.next('bot_vote_updated'),
    ]);
    expect(v1a.payload.agreedPlayerIds).toEqual([w1.payload.playerId]);
    expect(v1b.payload.agreedPlayerIds).toEqual([w1.payload.playerId]);

    // c3 joins while vote is already open -> immediately sees prompt & existing vote (1/3)
    c3.send({ type: 'join_room', payload: { roomName: 'VoteArena' } });
    const rj3 = await c3.next('room_joined');
    expect(rj3.payload.room.botVote?.active).toBe(true);
    expect(rj3.payload.room.botVote?.agreedPlayerIds).toEqual([w1.payload.playerId]);
    await Promise.all([c1.next('room_player_joined'), c2.next('room_player_joined')]);

    // c2 votes yes -> 2/3 (still waiting on c3)
    c2.send({ type: 'vote_fill_bots', payload: {} });
    const [v2a, v2b, v2c] = await Promise.all([
      c1.next('bot_vote_updated'),
      c2.next('bot_vote_updated'),
      c3.next('bot_vote_updated'),
    ]);
    expect(v2a.payload.agreedPlayerIds).toEqual([w1.payload.playerId, w2.payload.playerId]);
    expect(v2b.payload.agreedPlayerIds).toHaveLength(2);
    expect(v2c.payload.agreedPlayerIds).toHaveLength(2);

    // Non-voter c3 leaves -> remaining 2/2 are unanimous -> immediately fills 3 bots & starts!
    c3.send({ type: 'leave_room', payload: {} });
    await c3.next('left_room');
    const [gs1, gs2] = await Promise.all([c1.next('game_started'), c2.next('game_started')]);
    expect(gs1.payload.room.phase).toBe('playing');
    expect(gs1.payload.room.players).toHaveLength(5);
    expect(gs2.payload.yourHand).toHaveLength(4);

    const bots = gs1.payload.room.players.filter((p) => p.isBot);
    expect(bots).toHaveLength(3);
    expect(bots.map((b) => b.botIndex)).toEqual([1, 2, 3]);

    // Both humans give up -> 0 active/spectating humans -> room cleaned up & name reusable
    c1.send({ type: 'give_up', payload: {} });
    await c1.next('player_eliminated');
    c2.send({ type: 'give_up', payload: {} });
    await c2.next('player_eliminated');

    const healthRes = await fetch(`http://127.0.0.1:${srv.publicPort}/api/health`);
    const health = (await healthRes.json()) as HealthResponse;
    expect(health.activeRooms).toBe(0);
    expect(health.waitingRooms).toBe(0);

    // c3 can immediately reuse "VoteArena" (and test full human fill after prompt opens!)
    c3.send({ type: 'create_room', payload: { roomName: 'VoteArena', capacity: 2 } });
    await c3.next('room_joined');
    const openAgain = await c3.next('bot_vote_updated');
    expect(openAgain.payload.active).toBe(true);

    // c1 returns to lobby and fills the 2nd seat -> starts immediately with 0 bots (no vote needed)
    c1.send({ type: 'leave_room', payload: {} });
    await c1.next('left_room');
    c1.send({ type: 'join_room', payload: { roomName: 'VoteArena' } });
    const [fullGs1, fullGs3] = await Promise.all([
      c1.next('game_started'),
      c3.next('game_started'),
    ]);
    expect(fullGs1.payload.room.players.filter((p) => p.isBot)).toHaveLength(0);
    expect(fullGs3.payload.room.players).toHaveLength(2);

    c1.close();
    c2.close();
    c3.close();
  });
});
