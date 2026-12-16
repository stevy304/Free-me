import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * In development /api is forwarded to the Getplay API (apps/api, port 4000 by default; GETPLAY_API changes it), so the
 * session cookie is first-party. The API only accepts changes from origins it knows: add this app's address to its
 * EXTRA_ORIGINS (for example http://localhost:5173, or the forwarded port's address in a Codespace).
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.GETPLAY_API || 'http://localhost:4000';
  return {
    plugins: [react(), tailwindcss()],
    server: {
      // Codespaces and other tunnels serve the dev server under their own host names.
      allowedHosts: ['.app.github.dev', '.githubpreview.dev'],
      proxy: { '/api': { target, ws: true, xfwd: true } },
    },
    preview: { proxy: { '/api': { target, ws: true, xfwd: true } } },
  };
});
