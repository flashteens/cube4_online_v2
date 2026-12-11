/**
 * Atomic JSON-persisted System Broadcast Store
 * Author: FlashTeens
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SystemBroadcastItem } from '@cube4/shared';

export interface IBroadcastStore {
  getAll(): SystemBroadcastItem[];
  append(message: string): SystemBroadcastItem;
  removeById(id: string): boolean;
  clearAll(): number;
}

export class FileBroadcastStore implements IBroadcastStore {
  private items: SystemBroadcastItem[] = [];
  private readonly filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'broadcasts.json');
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.items = [];
        return;
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.items = parsed
          .filter(
            (x): x is SystemBroadcastItem =>
              typeof x === 'object' &&
              x !== null &&
              typeof x.id === 'string' &&
              typeof x.message === 'string' &&
              typeof x.createdAt === 'number',
          )
          .sort((a, b) => b.createdAt - a.createdAt);
      }
    } catch {
      this.items = [];
    }
  }

  private persistAtomic(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.items, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.filePath);
  }

  /** Returns broadcasts ordered newest-to-oldest. */
  getAll(): SystemBroadcastItem[] {
    return [...this.items];
  }

  append(message: string): SystemBroadcastItem {
    const item: SystemBroadcastItem = {
      id: crypto.randomUUID(),
      message: message.trim(),
      createdAt: Date.now(),
    };
    // Keep newest first
    this.items.unshift(item);
    this.persistAtomic();
    return item;
  }

  removeById(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((x) => x.id !== id);
    if (this.items.length !== before) {
      this.persistAtomic();
      return true;
    }
    return false;
  }

  clearAll(): number {
    const count = this.items.length;
    if (count > 0) {
      this.items = [];
      this.persistAtomic();
    }
    return count;
  }
}
