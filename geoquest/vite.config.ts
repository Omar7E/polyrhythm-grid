import react from '@vitejs/plugin-react'
import { readFileSync, readdirSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

// Emits /sw.js with the exact list of built files so the installed app opens offline.
function serviceWorker(): Plugin {
  return {
    name: 'geoquest-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const built = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f)).map((f) => `/${f}`);
      const shell = ['/', '/index.html', '/world.json', '/manifest.webmanifest', '/favicon.svg',
        '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', ...built];
      const flags = readdirSync('public/flags').map((f) => `/flags/${f}`);
      const code = readFileSync('sw-template.js', 'utf8')
        .replace('__VERSION__', JSON.stringify(Date.now().toString(36)))
        .replace('__SHELL__', JSON.stringify(shell))
        .replace('__FLAGS__', JSON.stringify(flags));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: code });
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorker()],
})
