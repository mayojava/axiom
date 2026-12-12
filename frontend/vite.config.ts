import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development, the UI calls /api/... and Vite forwards it to the backend on :8080.
// Same origin for the browser = no CORS problems, and the WebSocket goes through too.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
