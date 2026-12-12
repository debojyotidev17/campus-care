import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: '.',
  server: { port: 5173, proxy: { '/api': 'http://localhost:3001' } },
  test: { environment: 'node' },
});
