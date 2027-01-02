import { tmpdir } from 'node:os'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Two development servers must not share one cache: each would delete files the other still serves.
const port = process.argv[process.argv.indexOf('--port') + 1]
const cache = process.argv.includes('--port') ? `stocketics-crm-vite-${port}` : 'stocketics-crm-vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // This project lives on Google Drive, which is slow for thousands of small cache files. Keeping them on the computer opens screens faster while developing.
  cacheDir: join(tmpdir(), cache),
  // Google Drive does not report every saved file, so the server looks for changes itself. Without this an open page can mix old styles with new screens.
  server: { watch: { usePolling: true, interval: 1000, ignored: ['**/dist/**', '**/supabase/**', '**/docs/**', '**/public/**'] }, warmup: { clientFiles: ['./src/main.tsx', './src/app/screens/*.tsx'] } },
  // Every package is prepared at the start. One found later would make open pages ask for files that are gone.
  optimizeDeps: { include: ['@supabase/supabase-js', 'canvas-confetti', 'lightweight-charts', 'lucide-react', 'tesseract.js', 'xlsx'] },
})
