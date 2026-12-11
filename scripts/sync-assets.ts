/**
 * Synchronizes shared game assets (cards, bgm, sfx, favicon) into
 * play/public/assets/ and website/public/assets/ with clean URL-safe filenames.
 * Author: FlashTeens
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function copyDir(src: string, dest: string, rename?: (name: string) => string): number {
  fs.mkdirSync(dest, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const outName = rename ? rename(entry.name) : entry.name;
    fs.writeFileSync(path.join(dest, outName), fs.readFileSync(path.join(src, entry.name)));
    count++;
  }
  return count;
}

const normalizeSfxName = (name: string): string => name.toLowerCase().replace(/\s+/g, '_');

const playAssets = path.join(rootDir, 'play', 'public', 'assets');
const websiteAssets = path.join(rootDir, 'website', 'public', 'assets');

const playCards = copyDir(path.join(rootDir, 'cards'), path.join(playAssets, 'cards'));
const playBgm = copyDir(path.join(rootDir, 'bgm'), path.join(playAssets, 'bgm'));
const playSfx = copyDir(path.join(rootDir, 'sfx'), path.join(playAssets, 'sfx'), normalizeSfxName);

const webCards = copyDir(path.join(rootDir, 'cards'), path.join(websiteAssets, 'cards'));
const webBgm = copyDir(path.join(rootDir, 'bgm'), path.join(websiteAssets, 'bgm'));

const faviconSrc = path.join(rootDir, 'assets', 'favicon.ico');
if (fs.existsSync(faviconSrc)) {
  const favBuf = fs.readFileSync(faviconSrc);
  fs.writeFileSync(path.join(rootDir, 'play', 'public', 'favicon.ico'), favBuf);
  fs.writeFileSync(path.join(rootDir, 'website', 'public', 'favicon.ico'), favBuf);
}

console.log(
  `Synced assets -> play: ${playCards} cards, ${playBgm} bgm, ${playSfx} sfx | website: ${webCards} cards, ${webBgm} bgm`,
);
