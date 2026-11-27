import { defineConfig } from 'vite'

export default defineConfig({
  // A phone can open the dev page by this computer's Bonjour name (MacBook-Air-4.local), which stays
  // the same when the Mac changes network, where its IP does not. Vite refuses names it does not know.
  server: { port: 5173, strictPort: true, allowedHosts: ['.local'] },
})
