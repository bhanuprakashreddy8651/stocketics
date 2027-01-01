import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

/** Stops a build that could never reach the database, or that would publish a private key. */
function checkConnection(env: Record<string, string>) {
  const url = (env.VITE_SUPABASE_URL ?? '').trim(), key = (env.VITE_SUPABASE_ANON_KEY ?? '').trim()
  let problem = ''
  if (!/^https?:\/\/[^/\s]+\/?$/.test(url) || url.includes('YOUR_PROJECT_ID')) problem = 'VITE_SUPABASE_URL is missing or is not a project address such as https://abc.supabase.co.'
  else if (!key || key === 'YOUR_SUPABASE_ANON_KEY') problem = 'VITE_SUPABASE_ANON_KEY is missing.'
  else {
    let role = ''
    try { role = JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8')).role } catch { /* Newer keys are not JWTs. */ }
    if (key.startsWith('sb_secret_') || role === 'service_role') problem = 'VITE_SUPABASE_ANON_KEY holds a secret key. Use the publishable (anon) key: this value is visible to every visitor.'
  }
  if (problem) throw new Error(`${problem}\nSet both values in .env.local, or in the build settings of the hosting service. See DEPLOYMENT.md.`)
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  if (command === 'build') checkConnection(loadEnv(mode, process.cwd(), 'VITE_'))
  return {
    plugins: [react()],
    server: {
      proxy: {
        '/kite-api': {
          target: 'https://api.kite.trade',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/kite-api/, ''),
          secure: false,
        },
      },
    },
  }
})
