/**
 * Cube4 Online — Admin System Broadcast CLI
 * Usage:
 *   ADMIN_TOKEN=secret npm run broadcast -- send "Server maintenance in 5 minutes"
 *   ADMIN_TOKEN=secret npm run broadcast -- list
 *   ADMIN_TOKEN=secret npm run broadcast -- clear
 * Author: FlashTeens
 */

const adminUrl = (process.env.ADMIN_URL || 'http://127.0.0.1:8081').replace(/\/$/, '');
const adminToken = process.env.ADMIN_TOKEN;

function usage(): void {
  console.log('Cube4 Online Admin Broadcast CLI');
  console.log('Usage:');
  console.log('  ADMIN_TOKEN=<token> npm run broadcast -- send "<message>"');
  console.log('  ADMIN_TOKEN=<token> npm run broadcast -- list');
  console.log('  ADMIN_TOKEN=<token> npm run broadcast -- clear');
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h') {
    usage();
    return;
  }
  if (!adminToken) {
    console.error('Error: ADMIN_TOKEN environment variable is required.');
    process.exit(1);
  }

  const headers = {
    Authorization: `Bearer ${adminToken}`,
    'Content-Type': 'application/json',
  };

  if (cmd === 'send') {
    const message = rest.join(' ').trim();
    if (!message) {
      console.error('Error: Please provide a non-empty broadcast message.');
      process.exit(1);
    }
    const res = await fetch(`${adminUrl}/admin/broadcast`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message }),
    });
    const data = (await res.json()) as { item?: unknown };
    if (!res.ok) {
      console.error(`Failed (${res.status}):`, data);
      process.exit(1);
    }
    console.log('Broadcast sent & persisted:', data.item);
  } else if (cmd === 'list') {
    const res = await fetch(`${adminUrl}/admin/broadcasts`, { headers });
    const data = (await res.json()) as {
      broadcasts?: Array<{ id: string; message: string; createdAt: number }>;
    };
    if (!res.ok) {
      console.error(`Failed (${res.status}):`, data);
      process.exit(1);
    }
    const list = data.broadcasts ?? [];
    if (list.length === 0) {
      console.log('No active system broadcasts.');
    } else {
      console.log(`Active system broadcasts (${list.length}, newest first):`);
      list.forEach((b, i) => {
        console.log(`  ${i + 1}. [${new Date(b.createdAt).toISOString()}] (${b.id}) ${b.message}`);
      });
    }
  } else if (cmd === 'clear') {
    const res = await fetch(`${adminUrl}/admin/broadcasts`, {
      method: 'DELETE',
      headers,
    });
    const data = (await res.json()) as { item?: unknown };
    if (!res.ok) {
      console.error(`Failed (${res.status}):`, data);
      process.exit(1);
    }
    console.log('Cleared broadcasts:', data);
  } else {
    console.error(`Unknown command: ${cmd}`);
    usage();
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('CLI error:', err);
  process.exit(1);
});
