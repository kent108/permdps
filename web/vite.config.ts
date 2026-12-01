import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // En développement, l'API tourne à part (npm run dev:server) : on lui transmet /api.
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
