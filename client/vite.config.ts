import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5175,
    strictPort: false,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        xfwd: true,
      },
      '/mcp': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/.well-known': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
