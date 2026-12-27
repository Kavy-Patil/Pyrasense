import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { online } from './server/online.mjs';
import { pyrasenseDb } from './server/pyrasenseDb.mjs';

export default defineConfig(({ isSsrBuild }) => ({
  // pyrasenseDb: /api/* routes backed by ../database (SQLite), in both `vite` and `vite preview`.
  // online: `--mode online` builds the version for a web host, which carries its own copy of the database's contents.
  plugins: [react(), tailwindcss(), pyrasenseDb(), online()],
  // the checks (npm run …:test) are server builds that run in Node: they need no copy of the 86 MB in public/
  build: { copyPublicDir: !isSsrBuild },
  server: { port: 5173, host: '127.0.0.1' },
}));
