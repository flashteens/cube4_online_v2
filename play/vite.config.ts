import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

function safeCopyPublicPlugin(): Plugin {
  let outDir = 'dist';
  let publicDir = 'public';
  return {
    name: 'safe-copy-public',
    configResolved(cfg) {
      outDir = path.resolve(cfg.root, cfg.build.outDir);
      publicDir = path.resolve(cfg.root, 'public');
    },
    closeBundle() {
      const walk = (src: string, dst: string) => {
        if (!fs.existsSync(src)) return;
        fs.mkdirSync(dst, { recursive: true });
        for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
          const s = path.join(src, entry.name);
          const d = path.join(dst, entry.name);
          if (entry.isDirectory()) walk(s, d);
          else if (entry.isFile()) fs.writeFileSync(d, fs.readFileSync(s));
        }
      };
      walk(publicDir, outDir);
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  plugins: [react(), tailwindcss(), safeCopyPublicPlugin()],
  build: {
    copyPublicDir: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/ws': {
        target: 'ws://127.0.0.1:8080',
        ws: true,
      },
      '/api': {
        target: 'http://127.0.0.1:8080',
      },
    },
  },
});
