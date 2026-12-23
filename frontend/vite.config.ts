import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { pyrasenseDb } from './server/pyrasenseDb.mjs';

export default defineConfig({
  // pyrasenseDb: /api/* routes backed by ../database (SQLite), in both `vite` and `vite preview`.
  plugins: [react(), tailwindcss(), pyrasenseDb()],
  server: { port: 5173, host: '127.0.0.1' },
});
