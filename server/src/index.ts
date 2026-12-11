/**
 * Cube4 Online Server Entrypoint
 * Author: FlashTeens
 */
import { loadServerConfig } from './config.js';
import { startCube4Server } from './httpServer.js';

async function main(): Promise<void> {
  const config = loadServerConfig();
  const running = await startCube4Server(config);

  console.log(
    `[Cube4 Server v${config.version}] Public HTTP & WS listening on http://${config.host}:${running.publicPort} (ws path: /ws, health: /api/health)`,
  );
  console.log(
    `[Cube4 Server v${config.version}] Admin Broadcast API on http://${config.adminHost}:${running.adminPort} (auth: ${config.adminToken ? 'enabled' : 'DISABLED - set ADMIN_TOKEN'})`,
  );
  if (config.staticWebsiteDir) {
    console.log(`[Cube4 Server] Unified mode: serving website from ${config.staticWebsiteDir}`);
  }
  if (config.staticPlayDir) {
    console.log(`[Cube4 Server] Unified mode: serving play client from ${config.staticPlayDir} at /play/`);
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[Cube4 Server] Received ${signal}, shutting down gracefully...`);
    const forceTimer = setTimeout(() => process.exit(1), 5000);
    forceTimer.unref();
    await running.close();
    console.log('[Cube4 Server] Shutdown complete.');
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[Cube4 Server] Fatal startup error:', err);
  process.exit(1);
});
