import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npx vite` serves the shop on http://localhost:5173; SPA routes fall back to index.html.
export default defineConfig({ plugins: [react()], server: { port: 5173, strictPort: true } });
