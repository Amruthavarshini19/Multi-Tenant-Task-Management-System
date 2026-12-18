import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// `npm run dev` proxies /api to the backend. Default: a backend started with
// `npm run dev` in ./backend (port 4000). Set VITE_API_PROXY to point elsewhere,
// e.g. http://localhost:8080 for the Docker setup.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://localhost:4000',
        changeOrigin: true,
      }
    }
  }
})
