import { tmpdir } from 'node:os'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // This project lives on Google Drive, which is slow for thousands of small cache files. Keeping them on the computer opens screens faster while developing.
  cacheDir: join(tmpdir(), 'stocketics-crm-vite'),
  server: { warmup: { clientFiles: ['./src/main.tsx', './src/app/screens/*.tsx'] } },
  optimizeDeps: { include: ['@supabase/supabase-js', 'lucide-react', 'chart.js', 'react-chartjs-2', 'xlsx'] },
})
