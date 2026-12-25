import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the browser talks to Vite (port 5173). Vite forwards /api to the gateway.
const gateway = process.env.GATEWAY_URL || 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { target: gateway, ws: true } } },
  // `vite preview` serves the production build; it needs the same /api forwarding, so the built
  // app can be looked at (and measured) here without a hosting provider.
  preview: { port: 4173, proxy: { '/api': { target: gateway, ws: true } } },
  test: { environment: 'jsdom', globals: true },
});
